"""
Unit Tests for Engine 2: Workload Scheduling
"""
import pytest
from datetime import datetime, timezone, timedelta
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.base import Base
from app.models.resources import Resource
from app.models.users import User
from app.models.jobs import Job, WorkloadType, LabSession
from app.engines.e2_scheduling.scheduler import WorkloadSchedulingService
from app.engines.e2_scheduling.schemas import WorkloadSubmission, SchedulingPolicy
from app.engines.e2_scheduling.validator import ValidationError
from app.engines.e4_monitoring.host_health import host_health_guard

@pytest.fixture
def scheduling_db():
    """In-memory SQLite database session isolated per test"""
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)

    with Session(engine) as session:
        # Seed test user
        user = User(
            user_id="e2_tester",
            role="student",
            full_name="E2 Tester",
            email="e2@kletech.ac.in",
            password_hash="fakehash"
        )
        session.add(user)

        # Seed workload types
        wt1 = WorkloadType(
            type_code="code_eval", name="Code Eval", default_need_class=2,
            max_time_limit_s=30, max_cpu_milli=4000, max_ram_mib=4096, max_vram_mib=0
        )
        wt2 = WorkloadType(
            type_code="mixed", name="Mixed", default_need_class=3,
            max_time_limit_s=300, max_cpu_milli=16000, max_ram_mib=65536, max_vram_mib=14745
        )
        session.add_all([wt1, wt2])

        # Seed resources: CPU 10000 (res 1000, free 9000), RAM 50000 (res 5000, free 45000), 1 GPU free 9000
        cpu = Resource(resource_id=1, kind="cpu", gpu_index=None, total=10000, reserved=1000, allocated=0)
        ram = Resource(resource_id=2, kind="ram", gpu_index=None, total=50000, reserved=5000, allocated=0)
        gpu = Resource(resource_id=3, kind="vram", gpu_index=0, total=10000, reserved=1000, allocated=0)
        session.add_all([cpu, ram, gpu])

        session.commit()
        yield session

def test_workload_validation(scheduling_db):
    e2 = WorkloadSchedulingService()

    # Valid submission
    sub = WorkloadSubmission(
        workload_type="code_eval",
        cpu_milli=1000,
        ram_mib=2048,
        vram_mib=0,
        time_limit_s=10,
        payload_path="storage/jobs/1/p.c"
    )
    job = e2.submit_workload(scheduling_db, "e2_tester", sub)
    assert job.job_id is not None
    assert job.state == "queued"
    assert job.need_class == 2

    # Invalid CPU exceeding limit
    with pytest.raises(ValidationError):
        bad_cpu = WorkloadSubmission(
            workload_type="code_eval", cpu_milli=10000, ram_mib=2048, vram_mib=0,
            time_limit_s=10, payload_path="p"
        )
        e2.submit_workload(scheduling_db, "e2_tester", bad_cpu)

    # Invalid negative time limit
    with pytest.raises(Exception):
        bad_time = WorkloadSubmission(
            workload_type="code_eval", cpu_milli=1000, ram_mib=2048, vram_mib=0,
            time_limit_s=-5, payload_path="p"
        )
        e2.submit_workload(scheduling_db, "e2_tester", bad_time)

def test_need_class_derivation_from_exam_session(scheduling_db):
    e2 = WorkloadSchedulingService()
    now = datetime.now(timezone.utc)

    # Create active exam session
    faculty = User(user_id="prof_v", role="faculty", full_name="Prof", email="p@k.in", password_hash="h")
    scheduling_db.add(faculty)
    exam = LabSession(
        faculty_id="prof_v",
        title="DBMS Exam",
        kind="exam",
        opens_at=now - timedelta(minutes=10),
        closes_at=now + timedelta(hours=2)
    )
    scheduling_db.add(exam)
    scheduling_db.commit()

    sub = WorkloadSubmission(
        workload_type="code_eval",
        cpu_milli=1000,
        ram_mib=1024,
        vram_mib=0,
        time_limit_s=5,
        payload_path="p.c",
        lab_session_id=exam.lab_session_id
    )
    job = e2.submit_workload(scheduling_db, "e2_tester", sub)
    assert job.need_class == 1 # Exam derived priority 1

def test_need_class_derivation_from_evaluation_vs_normal(scheduling_db):
    e2 = WorkloadSchedulingService()

    # Evaluation submission with problem_id set -> Need Class 1
    sub_eval = WorkloadSubmission(
        workload_type="code_eval",
        cpu_milli=1000,
        ram_mib=1024,
        vram_mib=0,
        time_limit_s=5,
        payload_path="p.c",
        problem_id=101
    )
    job_eval = e2.submit_workload(scheduling_db, "e2_tester", sub_eval)
    assert job_eval.need_class == 1

    # Normal runner execution without problem_id -> Need Class 2
    sub_normal = WorkloadSubmission(
        workload_type="code_eval",
        cpu_milli=1000,
        ram_mib=1024,
        vram_mib=0,
        time_limit_s=5,
        payload_path="p.c",
        problem_id=None
    )
    job_normal = e2.submit_workload(scheduling_db, "e2_tester", sub_normal)
    assert job_normal.need_class == 2

def test_fcfs_arrival_order_and_hol_blocking(scheduling_db):
    e2 = WorkloadSchedulingService()
    e2.set_policy(SchedulingPolicy.FCFS)
    e2.queue.clear()

    # Job 1 arrives first: requires 12000 CPU (free is only 9000, so it does not fit)
    # Job 2 arrives second: requires 1000 CPU (fits easily)
    j1 = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="mixed", cpu_milli=12000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))
    j2 = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="mixed", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))

    # FCFS admission cycle: Head (Job 1) does NOT fit. Strict Head-of-Line blocking asserts Job 2 CANNOT bypass it!
    admitted = e2.run_admission_cycle(scheduling_db)
    assert admitted is None
    assert e2.queue.size() == 2
    assert e2.queue.head_fifo().job_id == j1.job_id

def test_priority_by_need_and_tie_breaking(scheduling_db):
    e2 = WorkloadSchedulingService()
    e2.set_policy(SchedulingPolicy.PRIORITY_BY_NEED)
    e2.queue.clear()

    # Job 1 arrives first with need_class=3 (Normal)
    j1 = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="mixed", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))
    # Job 2 arrives later with need_class=2 (High - code_eval)
    j2 = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="code_eval", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))

    # Under Priority by Need, Job 2 (need_class=2) must be admitted ahead of Job 1 (need_class=3)
    admitted_job_id = e2.run_admission_cycle(scheduling_db)
    assert admitted_job_id == j2.job_id
    assert e2.queue.size() == 1
    assert e2.queue.get(j1.job_id) is not None

def test_starvation_guard_60_seconds(scheduling_db):
    e2 = WorkloadSchedulingService()
    e2.set_policy(SchedulingPolicy.PRIORITY_BY_NEED)
    e2.queue.clear()

    # Old job with need_class=3 that has waited 65 seconds
    now = datetime.now(timezone.utc)
    old_time = now - timedelta(seconds=65)

    j_starving = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="mixed", cpu_milli=2000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))
    # Manually backdate submitted_at in DB and queue
    j_starving.submitted_at = old_time
    scheduling_db.commit()
    entry = e2.queue.get(j_starving.job_id)
    entry.submitted_at = old_time

    # Fresh job arrives with higher priority (need_class=2)
    j_fresh = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="code_eval", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))

    # Starvation guard MUST trigger for j_starving and admit it over j_fresh!
    admitted_id = e2.run_admission_cycle(scheduling_db)
    assert admitted_id == j_starving.job_id

def test_cancellation_of_queued_job(scheduling_db):
    e2 = WorkloadSchedulingService()
    e2.queue.clear()

    job = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="code_eval", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))
    assert e2.queue.size() == 1

    cancelled = e2.cancel_queued_job(scheduling_db, job.job_id, "user:e2_tester")
    assert cancelled is True
    assert e2.queue.size() == 0

    # Job state in DB must be cancelled
    updated_job = scheduling_db.query(Job).filter(Job.job_id == job.job_id).first()
    assert updated_job.state == "cancelled"

def test_admission_pause_guard(scheduling_db):
    e2 = WorkloadSchedulingService()
    e2.queue.clear()

    job = e2.submit_workload(scheduling_db, "e2_tester", WorkloadSubmission(
        workload_type="code_eval", cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=10, payload_path="p"
    ))

    # Pause admissions via host health guard
    host_health_guard.pause_admission("Test Maintenance")

    # Admission cycle must skip and admit nothing
    admitted = e2.run_admission_cycle(scheduling_db)
    assert admitted is None
    assert e2.queue.size() == 1

    # Resume admissions
    host_health_guard.resume_admission()
    admitted2 = e2.run_admission_cycle(scheduling_db)
    assert admitted2 == job.job_id
    assert e2.queue.size() == 0
