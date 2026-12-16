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
from app.models.users import User
from app.models.jobs import WorkloadType
from app.models.execution import Problem
from app.models.resources import Resource
from app.engines.e4_monitoring.schemas import SessionUser, UserRole
from app.api.v1.lab_sessions import (
    LAB_FIXED_CPU_MILLI,
    LAB_FIXED_RAM_MIB,
    LAB_FIXED_PER_JOB_CPU_MILLI,
    LAB_FIXED_PER_JOB_RAM_MIB,
    CreateLabSessionRequest,
    UpdateLabSessionRequest,
    create_lab_session,
    update_lab_session,
    list_lab_sessions,
)
from app.api.v1.jobs import JobSubmitRequest, submit_job


@pytest.fixture
def session_db():
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)
    with Session(engine) as db:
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
