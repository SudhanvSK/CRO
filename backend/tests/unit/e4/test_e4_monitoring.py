"""
Unit Tests for Engine 4: Job Monitoring, Auth, State Tracking & Recovery
"""
import pytest
from datetime import datetime, timezone, timedelta
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.base import Base
from app.models.users import User, LoginSession, JobStateHistory, WorkerLiveness
from app.models.jobs import Job, WorkloadType
from app.models.execution import Attempt
from app.engines.e4_monitoring.auth_service import AuthService
from app.engines.e4_monitoring.state_service import StateTrackingService, InvalidStateTransitionError
from app.engines.e4_monitoring.heartbeat_service import HeartbeatMonitorService
from app.engines.e4_monitoring.recovery_coordinator import RecoveryCoordinator
from app.engines.e4_monitoring.host_health import HostHealthGuard
from app.engines.e4_monitoring.schemas import UserRole, JobState, WorkerStatus

@pytest.fixture
def db_session():
    """In-memory SQLite database session isolated per test"""
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)

    with Session(engine) as session:
        wt = WorkloadType(
            type_code="code_eval",
            name="Code Eval",
            default_need_class=2,
            max_time_limit_s=30,
            max_cpu_milli=4000,
            max_ram_mib=4096,
            max_vram_mib=0
        )
        session.add(wt)
        session.commit()
        yield session

def test_auth_and_session_lifecycle(db_session):
    auth = AuthService()

    # 1. Create user
    user = auth.create_user(
        db_session, "01FE24BCS114", "student", "Sudhanv Kulkarni", "sudhanv@kletech.ac.in", "Password123"
    )
    assert user.user_id == "01FE24BCS114"
    assert user.role == "student"

    # 2. Login with wrong password
    bad_login = auth.authenticate_and_create_session(db_session, "01FE24BCS114", "WrongPassword")
    assert bad_login is None

    # 3. Login with correct password
    token_resp = auth.authenticate_and_create_session(db_session, "01FE24BCS114", "Password123")
    assert token_resp is not None
    assert token_resp.user_id == "01FE24BCS114"
    assert token_resp.role == UserRole.STUDENT
    assert len(token_resp.token) > 20

    # 4. Validate session
    session_user = auth.validate_session(db_session, token_resp.token)
    assert session_user is not None
    assert session_user.user_id == "01FE24BCS114"
    assert session_user.role == UserRole.STUDENT

    # 5. Role permissions
    assert auth.check_permission(session_user, [UserRole.STUDENT, UserRole.FACULTY]) is True
    assert auth.check_permission(session_user, [UserRole.ADMIN]) is False

    # 6. Revoke session
    assert auth.revoke_session(db_session, token_resp.token) is True
    assert auth.validate_session(db_session, token_resp.token) is None

def test_job_state_fsm_and_history(db_session):
    state_mgr = StateTrackingService()

    # Pre-seed user & job
    user = User(user_id="s1", role="student", full_name="Student", email="s@k.in", password_hash="h")
    db_session.add(user)
    job = Job(job_id=501, user_id="s1", type_code="code_eval", cpu_milli=1000, ram_mib=1024,
              vram_mib=0, time_limit_s=5, payload_path="p", need_class=2, state="queued")
    db_session.add(job)
    db_session.commit()

    # Legal transition sequence: queued -> admitted -> allocated -> running -> completed -> released
    state_mgr.transition_job_state(db_session, 501, JobState.ADMITTED, "system:e2", "Admitted by FCFS")
    assert job.state == "admitted"

    state_mgr.transition_job_state(db_session, 501, JobState.ALLOCATED, "system:e3", "Resources committed")
    assert job.state == "allocated"

    state_mgr.transition_job_state(db_session, 501, JobState.RUNNING, "system:e1", "Worker started")
    assert job.state == "running"

    state_mgr.transition_job_state(db_session, 501, JobState.COMPLETED, "system:e1", "Completed with exit 0")
    assert job.state == "completed"

    state_mgr.transition_job_state(db_session, 501, JobState.RELEASED, "system:e3", "Resources freed")
    assert job.state == "released"

    # Verify history table has all 5 transitions
    history = db_session.query(JobStateHistory).filter(JobStateHistory.job_id == 501).order_by(JobStateHistory.event_id.asc()).all()
    assert len(history) == 5
    assert history[0].from_state == "queued"
    assert history[0].to_state == "admitted"
    assert history[-1].to_state == "released"

def test_illegal_state_transition_blocked(db_session):
    state_mgr = StateTrackingService()

    user = User(user_id="s2", role="student", full_name="Student", email="s2@k.in", password_hash="h")
    db_session.add(user)
    job = Job(job_id=502, user_id="s2", type_code="code_eval", cpu_milli=1000, ram_mib=1024,
              vram_mib=0, time_limit_s=5, payload_path="p", need_class=2, state="queued")
    db_session.add(job)
    db_session.commit()

    # Attempt illegal jump: queued -> running (bypassing admission and allocation)
    with pytest.raises(InvalidStateTransitionError):
        state_mgr.transition_job_state(db_session, 502, JobState.RUNNING, "attacker", "Bypass check")

    assert job.state == "queued"

def test_heartbeat_reception_and_worker_loss_sweep(db_session):
    hb = HeartbeatMonitorService()
    now = datetime.now(timezone.utc)

    user = User(user_id="s3", role="student", full_name="Student", email="s3@k.in", password_hash="h")
    db_session.add(user)
    job = Job(job_id=503, user_id="s3", type_code="code_eval", cpu_milli=1000, ram_mib=1024,
              vram_mib=0, time_limit_s=5, payload_path="p", need_class=2, state="running")
    db_session.add(job)
    attempt = Attempt(attempt_id=10, job_id=503, attempt_no=1, sandbox_name="sb_10")
    db_session.add(attempt)
    db_session.commit()

    # 1. Register worker
    liveness = hb.register_worker(db_session, attempt_id=10, job_id=503)
    assert liveness.status == WorkerStatus.ALIVE.value

    # 2. Record normal heartbeat
    assert hb.record_heartbeat(db_session, attempt_id=10) is True

    # 3. Simulate missing heartbeats (> 6 seconds)
    liveness.last_beat_at = now - timedelta(seconds=7.0)
    db_session.commit()

    # 4. Sweep should detect loss
    lost_ids = hb.sweep_lost_workers(db_session)
    assert 10 in [w.attempt_id if hasattr(w, "attempt_id") else w for w in lost_ids]
    assert liveness.status == WorkerStatus.LOST.value

    # 5. Subsequent late heartbeat must be ignored
    late_ok = hb.record_heartbeat(db_session, attempt_id=10)
    assert late_ok is False

def test_recovery_coordinator_workflow(db_session):
    rec = RecoveryCoordinator()

    user = User(user_id="s4", role="student", full_name="Student", email="s4@k.in", password_hash="h")
    db_session.add(user)
    job = Job(job_id=504, user_id="s4", type_code="code_eval", cpu_milli=1000, ram_mib=1024,
              vram_mib=0, time_limit_s=5, payload_path="p", need_class=2, state="running", retry_count=0)
    db_session.add(job)
    attempt = Attempt(attempt_id=11, job_id=504, attempt_no=1, sandbox_name="sb_11")
    db_session.add(attempt)
    db_session.commit()

    stopped_jobs = []
    released_jobs = []
    requeued_jobs = []

    rec.register_engine_callbacks(
        stop_worker_fn=lambda j_id: stopped_jobs.append(j_id),
        release_resources_fn=lambda sess, j_id: released_jobs.append(j_id),
        requeue_job_fn=lambda j_id: requeued_jobs.append(j_id)
    )

    # First worker crash (retry 1 of 2)
    success = rec.recover_failed_worker(db_session, attempt_id=11, job_id=504)
    assert success is True
    assert 504 in stopped_jobs
    assert 504 in released_jobs
    assert 504 in requeued_jobs
    assert job.retry_count == 1
    assert job.state == "queued"

    # Second worker crash (retry 2 of 2)
    job.state = "running"
    db_session.commit()
    attempt2 = Attempt(attempt_id=12, job_id=504, attempt_no=2, sandbox_name="sb_12")
    db_session.add(attempt2)
    db_session.commit()

    success2 = rec.recover_failed_worker(db_session, attempt_id=12, job_id=504)
    assert success2 is True
    assert job.retry_count == 2
    assert job.state == "queued"

    # Third worker crash (retries exhausted, job must remain permanently failed/released)
    job.state = "running"
    db_session.commit()
    attempt3 = Attempt(attempt_id=13, job_id=504, attempt_no=3, sandbox_name="sb_13")
    db_session.add(attempt3)
    db_session.commit()

    success3 = rec.recover_failed_worker(db_session, attempt_id=13, job_id=504)
    assert success3 is False # Not requeued
    assert job.state == "released"
    assert job.retry_count == 2

def test_host_health_pause_resume():
    health = HostHealthGuard()
    assert health.is_admission_paused() is False

    events = []
    health.subscribe_pause_changed(lambda paused, reason: events.append((paused, reason)))

    health.pause_admission("Host memory exhausted")
    assert health.is_admission_paused() is True
    assert len(events) == 1
    assert events[0] == (True, "Host memory exhausted")

    health.resume_admission()
    assert health.is_admission_paused() is False
    assert len(events) == 2
    assert events[1][0] is False
