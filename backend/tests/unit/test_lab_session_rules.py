"""
Unit tests verifying:
1. Normal lab sessions (kind='lab') ignore custom/preset pool resources and receive
   fixed low-priority resources strictly below evaluations (kind='exam'), plus Class 2 priority.
2. Sessions return their exact assigned problem_ids and reject submissions referencing
   unassigned problems when problems are configured on the session.
"""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.base import Base
from app.models.users import User, FacultyStudent
from app.models.jobs import WorkloadType
from app.models.execution import Problem
from app.models.resources import Resource
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e4_monitoring.schemas import SessionUser, UserRole
from app.api.v1.lab_sessions import (
    LAB_FIXED_CPU_MILLI,
    LAB_FIXED_RAM_MIB,
    LAB_FIXED_PER_JOB_CPU_MILLI,
    LAB_FIXED_PER_JOB_RAM_MIB,
    CreateLabSessionRequest,
    FinishEvaluationRequest,
    TabStrikeRequest,
    UpdateLabSessionRequest,
    create_lab_session,
    finish_evaluation,
    record_tab_strike,
    update_lab_session,
    list_lab_sessions,
)
from app.api.v1.resources import get_resources
from app.api.v1.jobs import JobSubmitRequest, submit_job


@pytest.fixture
def session_db():
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)
    # Match production SessionLocalSync (autoflush=False) so unflushed ORM mutations are caught
    with Session(engine, autocommit=False, autoflush=False) as db:
        faculty = User(
            user_id="fac1",
            role="faculty",
            full_name="Faculty One",
            email="fac1@kletech.ac.in",
            password_hash="h",
        )
        student = User(
            user_id="01FE24BCS114",
            role="student",
            full_name="Student One",
            email="stu@kletech.ac.in",
            password_hash="h",
            faculty_id="fac1",
        )
        wt = WorkloadType(
            type_code="code_eval",
            name="Code Eval",
            default_need_class=2,
            max_time_limit_s=30,
            max_cpu_milli=4000,
            max_ram_mib=4096,
            max_vram_mib=0,
        )
        p1 = Problem(
            problem_id=1,
            created_by="fac1",
            title="Sum Two Numbers",
            description="Add two numbers",
            time_limit_ms=2000,
            memory_limit_mib=256,
        )
        p2 = Problem(
            problem_id=2,
            created_by="fac1",
            title="Multiply Numbers",
            description="Multiply two numbers",
            time_limit_ms=2000,
            memory_limit_mib=256,
        )
        cpu = Resource(resource_id=1, kind="cpu", gpu_index=None, total=16000, reserved=1600, allocated=0)
        ram = Resource(resource_id=2, kind="ram", gpu_index=None, total=16384, reserved=1639, allocated=0)
        db.add_all([faculty, student, wt, p1, p2, cpu, ram])
        db.commit()
        yield db


def _faculty_session_user() -> SessionUser:
    return SessionUser(
        user_id="fac1",
        role=UserRole.FACULTY,
        full_name="Faculty One",
        email="fac1@kletech.ac.in",
    )


def _student_session_user() -> SessionUser:
    return SessionUser(
        user_id="01FE24BCS114",
        role=UserRole.STUDENT,
        full_name="Student One",
        email="stu@kletech.ac.in",
        faculty_id="fac1",
    )


def test_lab_session_allocates_fixed_lower_resources_than_eval(session_db: Session):
    now = datetime.now(timezone.utc)
    fac_user = _faculty_session_user()

    # Attempt to create a 'lab' session passing larger resources — backend must lock to fixed pool
    lab_item = create_lab_session(
        req=CreateLabSessionRequest(
            title="Week 3 Practice Lab",
            kind="lab",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=2),
            cpu_milli=8000,
            ram_mib=8192,
            per_job_cpu_milli=2000,
            per_job_ram_mib=1024,
            problem_ids=[2],
        ),
        db=session_db,
        current_user=fac_user,
    )

    assert lab_item.cpu_milli == LAB_FIXED_CPU_MILLI == 1000
    assert lab_item.ram_mib == LAB_FIXED_RAM_MIB == 256
    assert lab_item.per_job_cpu_milli == LAB_FIXED_PER_JOB_CPU_MILLI == 500
    assert lab_item.per_job_ram_mib == LAB_FIXED_PER_JOB_RAM_MIB == 128

    # Updates on a 'lab' session also keep fixed low-priority pool limits
    updated_lab = update_lab_session(
        session_id=lab_item.lab_session_id,
        req=UpdateLabSessionRequest(cpu_milli=12000, ram_mib=16384),
        db=session_db,
        current_user=fac_user,
    )
    assert updated_lab.cpu_milli == 1000
    assert updated_lab.ram_mib == 256

    # Eval session ('exam') respects configured eval resources, strictly larger than lab
    exam_item = create_lab_session(
        req=CreateLabSessionRequest(
            title="Midterm Evaluation",
            kind="exam",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=2),
            cpu_milli=2000,
            ram_mib=512,
            per_job_cpu_milli=500,
            per_job_ram_mib=128,
            problem_ids=[1, 2],
        ),
        db=session_db,
        current_user=fac_user,
    )
    assert exam_item.cpu_milli > lab_item.cpu_milli
    assert exam_item.ram_mib > lab_item.ram_mib


def test_lab_session_exposes_only_selected_problems_and_rejects_unassigned(session_db: Session, tmp_path, monkeypatch):
    from app.core.config import settings
    from app.core.orchestrator import system_orchestrator

    monkeypatch.setattr(settings, "STORAGE_BASE_DIR", tmp_path)
    system_orchestrator.e2.queue.clear()

    now = datetime.now(timezone.utc)
    fac_user = _faculty_session_user()
    stu_user = _student_session_user()

    lab_item = create_lab_session(
        req=CreateLabSessionRequest(
            title="Targeted Problem Lab",
            kind="lab",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=2),
            problem_ids=[2],
        ),
        db=session_db,
        current_user=fac_user,
    )

    visible_sessions = list_lab_sessions(db=session_db, current_user=stu_user)
    assert len(visible_sessions) == 1
    assert visible_sessions[0].problem_ids == [2]
    assert [p.problem_id for p in visible_sessions[0].assigned_problems] == [2]

    fake_req = SimpleNamespace(
        headers={},
        client=SimpleNamespace(host="127.0.0.1"),
    )

    # Submitting unassigned problem #1 must fail with 400
    with pytest.raises(HTTPException) as exc_info:
        submit_job(
            req=JobSubmitRequest(
                workload_type="code_eval",
                problem_id=1,
                lab_session_id=lab_item.lab_session_id,
                cpu_milli=1000,
                ram_mib=512,
                vram_mib=0,
                time_limit_s=10,
                language="python",
                source_code="print(0)",
            ),
            request=fake_req,
            db=session_db,
            current_user=stu_user,
        )
    assert exc_info.value.status_code == 400

    # Submitting assigned problem #2 succeeds and runs at Class 2 priority
    try:
        resp = submit_job(
            req=JobSubmitRequest(
                workload_type="code_eval",
                problem_id=2,
                lab_session_id=lab_item.lab_session_id,
                cpu_milli=1000,
                ram_mib=512,
                vram_mib=0,
                time_limit_s=10,
                language="python",
                source_code="print(0)",
            ),
            request=fake_req,
            db=session_db,
            current_user=stu_user,
        )
        assert resp.need_class == 2
    finally:
        system_orchestrator.e2.queue.clear()


def test_eval_ends_and_releases_resources_when_all_mapped_students_finish(session_db: Session):
    now = datetime.now(timezone.utc)
    fac_user = _faculty_session_user()
    stu1_user = _student_session_user()

    # Second student mapped via many-to-many FacultyStudent link, plus an unrelated unmapped student
    stu2 = User(
        user_id="01FE24BCS115",
        role="student",
        full_name="Student Two",
        email="stu2@kletech.ac.in",
        password_hash="h",
        faculty_id=None,
    )
    stu_unmapped = User(
        user_id="01FE24BCS999",
        role="student",
        full_name="Unmapped Student",
        email="other@kletech.ac.in",
        password_hash="h",
        faculty_id="other_fac",
    )
    session_db.add_all([stu2, stu_unmapped])
    session_db.flush()
    session_db.add(FacultyStudent(faculty_id="fac1", student_id="01FE24BCS115"))
    session_db.commit()

    stu2_user = SessionUser(
        user_id="01FE24BCS115",
        role=UserRole.STUDENT,
        full_name="Student Two",
        email="stu2@kletech.ac.in",
    )

    exam = create_lab_session(
        req=CreateLabSessionRequest(
            title="Mapped Batch Evaluation",
            kind="exam",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=2),
            cpu_milli=4000,
            ram_mib=4096,
            per_job_cpu_milli=500,
            per_job_ram_mib=256,
            target_scope="all_mapped",
            problem_ids=[1],
        ),
        db=session_db,
        current_user=fac_user,
    )

    e3 = ResourceAllocationService()
    assert exam.lab_session_id in e3.get_active_session_reserves(session_db)
    assert get_resources(db=session_db).session_allocated_cpu == 4000

    # Student 1 finishes -> Student 2 is still pending, so exam stays active & keeps resources
    fin1 = finish_evaluation(
        session_id=exam.lab_session_id,
        req=FinishEvaluationRequest(auto_submitted=False),
        db=session_db,
        current_user=stu1_user,
    )
    assert fin1["session_ended"] is False
    assert exam.lab_session_id in e3.get_active_session_reserves(session_db)

    # Student 2 finishes -> all mapped students ended, so exam ends & frees resources immediately
    fin2 = finish_evaluation(
        session_id=exam.lab_session_id,
        req=FinishEvaluationRequest(auto_submitted=False),
        db=session_db,
        current_user=stu2_user,
    )
    assert fin2["session_ended"] is True
    assert e3.get_active_session_reserves(session_db) == {}
    res_snap = get_resources(db=session_db)
    assert res_snap.session_allocated_cpu == 0
    assert res_snap.session_allocated_ram == 0

    listed = list_lab_sessions(db=session_db, current_user=fac_user)
    match = next(s for s in listed if s.lab_session_id == exam.lab_session_id)
    assert match.is_active is False
    assert match.status_label == "COMPLETED"


def test_eval_ends_when_all_selected_students_finish_or_disqualify(session_db: Session):
    now = datetime.now(timezone.utc)
    fac_user = _faculty_session_user()
    stu1_user = _student_session_user()

    # Add stu2 (selected) and stu3 (mapped to fac1, NOT in selected list)
    stu2 = User(
        user_id="01FE24BCS201",
        role="student",
        full_name="Selected Two",
        email="s201@kletech.ac.in",
        password_hash="h",
        faculty_id="fac1",
    )
    stu3 = User(
        user_id="01FE24BCS202",
        role="student",
        full_name="Mapped Not Selected",
        email="s202@kletech.ac.in",
        password_hash="h",
        faculty_id="fac1",
    )
    session_db.add_all([stu2, stu3])
    session_db.commit()

    stu2_user = SessionUser(
        user_id="01FE24BCS201",
        role=UserRole.STUDENT,
        full_name="Selected Two",
        email="s201@kletech.ac.in",
        faculty_id="fac1",
    )

    exam = create_lab_session(
        req=CreateLabSessionRequest(
            title="Selected Roster Evaluation",
            kind="exam",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=2),
            cpu_milli=2000,
            ram_mib=2048,
            max_tab_switches=2,
            target_scope="selected",
            problem_ids=[1],
            student_ids=[stu1_user.user_id, stu2_user.user_id],
        ),
        db=session_db,
        current_user=fac_user,
    )

    e3 = ResourceAllocationService()
    assert exam.lab_session_id in e3.get_active_session_reserves(session_db)

    # Selected student 1 submits manually
    fin1 = finish_evaluation(
        session_id=exam.lab_session_id,
        req=FinishEvaluationRequest(auto_submitted=False),
        db=session_db,
        current_user=stu1_user,
    )
    assert fin1["session_ended"] is False

    # Selected student 2 hits 1st strike -> still active
    st1 = record_tab_strike(
        session_id=exam.lab_session_id,
        req=TabStrikeRequest(reason="Switched tab"),
        db=session_db,
        current_user=stu2_user,
    )
    assert st1["locked"] is False
    assert st1["session_ended"] is False

    # Selected student 2 hits 2nd (final) strike -> disqualified; all selected students have ended
    st2 = record_tab_strike(
        session_id=exam.lab_session_id,
        req=TabStrikeRequest(reason="Switched tab again"),
        db=session_db,
        current_user=stu2_user,
    )
    assert st2["locked"] is True
    assert st2["status"] == "disqualified"
    assert st2["session_ended"] is True
    assert e3.get_active_session_reserves(session_db) == {}


def test_http_start_and_finish_closes_session_with_autoflush_disabled():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    from app.api.deps import get_current_user, get_current_user_optional, get_db
    from app.api.v1.lab_sessions import router as lab_router
    from app.api.v1.resources import router as res_router

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionLocal() as db:
        db.add_all([
            User(user_id="fac1", role="faculty", full_name="Faculty One", email="fac1@kletech.ac.in", password_hash="h"),
            User(user_id="01FE24BCS120", role="student", full_name="Abhishek", email="stu@kletech.ac.in", password_hash="h", faculty_id="fac1"),
            Problem(problem_id=1, created_by="fac1", title="Sum", description="Add", time_limit_ms=2000, memory_limit_mib=256),
            Resource(resource_id=1, kind="cpu", gpu_index=None, total=16000, reserved=1600, allocated=0),
            Resource(resource_id=2, kind="ram", gpu_index=None, total=16384, reserved=1639, allocated=0),
        ])
        db.commit()

    fac_user = _faculty_session_user()
    stu_user = SessionUser(user_id="01FE24BCS120", role=UserRole.STUDENT, full_name="Abhishek", email="stu@kletech.ac.in", faculty_id="fac1")
    active_actor = {"user": fac_user}

    def override_get_db():
        s = SessionLocal()
        try:
            yield s
        finally:
            s.close()

    def override_get_user():
        return active_actor["user"]

    app = FastAPI()
    app.include_router(lab_router, prefix="/api")
    app.include_router(res_router, prefix="/api")
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_user
    app.dependency_overrides[get_current_user_optional] = override_get_user

    client = TestClient(app)
    now = datetime.now(timezone.utc)
    create_resp = client.post("/api/lab-sessions", json={
        "title": "Live HTTP Test",
        "kind": "exam",
        "opens_at": (now - timedelta(minutes=5)).isoformat(),
        "closes_at": (now + timedelta(hours=1)).isoformat(),
        "cpu_milli": 2000,
        "ram_mib": 512,
        "per_job_cpu_milli": 500,
        "per_job_ram_mib": 128,
        "target_scope": "selected",
        "problem_ids": [1],
        "student_ids": ["01FE24BCS120"],
    })
    assert create_resp.status_code == 201
    sid = create_resp.json()["lab_session_id"]

    res_before = client.get("/api/resources").json()
    assert res_before["session_allocated_cpu"] == 2000
    assert res_before["session_allocated_ram"] == 512

    active_actor["user"] = stu_user
    start_resp = client.post(f"/api/lab-sessions/{sid}/start")
    assert start_resp.status_code == 200

    fin_resp = client.post(f"/api/lab-sessions/{sid}/finish", json={"auto_submitted": False})
    assert fin_resp.status_code == 200
    fin_data = fin_resp.json()
    assert fin_data["session_ended"] is True

    res_after = client.get("/api/resources").json()
    assert res_after["session_allocated_cpu"] == 0
    assert res_after["session_allocated_ram"] == 0
    assert res_after["active_lab_sessions"] == []

    list_after = client.get("/api/lab-sessions").json()
    assert list_after[0]["status_label"] == "COMPLETED"
    assert list_after[0]["is_active"] is False


def test_faculty_sees_only_own_completed_history_and_all_active_upcoming(session_db: Session):
    now = datetime.now(timezone.utc)
    fac1_user = _faculty_session_user()
    fac2_row = User(
        user_id="fac2",
        role="faculty",
        full_name="Faculty Two",
        email="fac2@kletech.ac.in",
        password_hash="h",
    )
    admin_row = User(
        user_id="admin",
        role="admin",
        full_name="System Admin",
        email="admin@kletech.ac.in",
        password_hash="h",
    )
    session_db.add_all([fac2_row, admin_row])
    session_db.commit()

    fac2_user = SessionUser(
        user_id="fac2",
        role=UserRole.FACULTY,
        full_name="Faculty Two",
        email="fac2@kletech.ac.in",
    )
    admin_user = SessionUser(
        user_id="admin",
        role=UserRole.ADMIN,
        full_name="System Admin",
        email="admin@kletech.ac.in",
    )

    s_fac1_active = create_lab_session(
        req=CreateLabSessionRequest(
            title="Fac1 Active Exam",
            kind="exam",
            opens_at=now - timedelta(minutes=10),
            closes_at=now + timedelta(hours=1),
            problem_ids=[1],
        ),
        db=session_db,
        current_user=fac1_user,
    )
    s_fac1_upcoming = create_lab_session(
        req=CreateLabSessionRequest(
            title="Fac1 Upcoming Lab",
            kind="lab",
            opens_at=now + timedelta(hours=2),
            closes_at=now + timedelta(hours=4),
            problem_ids=[1],
        ),
        db=session_db,
        current_user=fac1_user,
    )
    s_fac1_history = create_lab_session(
        req=CreateLabSessionRequest(
            title="Fac1 Old Completed",
            kind="exam",
            opens_at=now - timedelta(hours=4),
            closes_at=now - timedelta(hours=2),
            problem_ids=[1],
        ),
        db=session_db,
        current_user=fac1_user,
    )
    s_fac2_history = create_lab_session(
        req=CreateLabSessionRequest(
            title="Fac2 Own Completed",
            kind="lab",
            opens_at=now - timedelta(hours=3),
            closes_at=now - timedelta(hours=1),
            problem_ids=[1],
        ),
        db=session_db,
        current_user=fac2_user,
    )

    fac2_visible = list_lab_sessions(db=session_db, current_user=fac2_user)
    visible_titles = {s.title: s for s in fac2_visible}
    assert s_fac1_active.title in visible_titles
    assert s_fac1_upcoming.title in visible_titles
    assert s_fac2_history.title in visible_titles
    assert s_fac1_history.title not in visible_titles
    assert visible_titles[s_fac1_active.title].faculty_name == "Faculty One"
    assert visible_titles[s_fac2_history.title].faculty_name == "Faculty Two"

    # Admin continues to see all history across faculties
    admin_visible = list_lab_sessions(db=session_db, current_user=admin_user)
    assert len(admin_visible) == 4



