"""
Unit Tests for Engine 3: Transaction-Safe Resource Allocation
"""
import pytest
from datetime import datetime, timezone
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.base import Base
from app.models.resources import Resource, Allocation, AllocationItem, AllocationAudit
from app.models.users import User
from app.models.jobs import Job, WorkloadType
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e3_allocation.schemas import ResourceVector, AllocationOutcome, ReleaseOutcome

@pytest.fixture
def db_session():
    """In-memory SQLite database session isolated per test"""
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)

    with Session(engine) as session:
        # Seed test user
        user = User(
            user_id="test_user",
            role="student",
            full_name="Test Student",
            email="test@kletech.ac.in",
            password_hash="fakehash"
        )
        session.add(user)

        # Seed test workload type
        wt = WorkloadType(
            type_code="mixed",
            name="Mixed Workload",
            default_need_class=3,
            max_time_limit_s=300,
            max_cpu_milli=16000,
            max_ram_mib=65536,
            max_vram_mib=14745
        )
        session.add(wt)

        # Seed test resources (CPU, RAM, 2x GPUs)
        # Total: CPU 32000 (res 3200), RAM 131072 (res 13108), GPU0 16384 (res 1639), GPU1 16384 (res 1639)
        res_list = [
            Resource(resource_id=1, kind="cpu", gpu_index=None, total=32000, reserved=3200, allocated=0),
            Resource(resource_id=2, kind="ram", gpu_index=None, total=131072, reserved=13108, allocated=0),
            Resource(resource_id=3, kind="vram", gpu_index=0, total=16384, reserved=1639, allocated=0),
            Resource(resource_id=4, kind="vram", gpu_index=1, total=16384, reserved=1639, allocated=0),
        ]
        session.add_all(res_list)
        session.commit()

        yield session

def create_test_job(session: Session, job_id: int, cpu: int = 1000, ram: int = 2048, vram: int = 0) -> Job:
    job = Job(
        job_id=job_id,
        user_id="test_user",
        type_code="mixed",
        cpu_milli=cpu,
        ram_mib=ram,
        vram_mib=vram,
        time_limit_s=10,
        payload_path="storage/jobs/1/script.py",
        need_class=3,
        state="queued",
        retry_count=0
    )
    session.add(job)
    session.commit()
    return job

def test_initial_capacity_and_reserve(db_session):
    e3 = ResourceAllocationService()
    snap = e3.get_capacity_snapshot(db_session)
    assert snap.total_cpu_milli == 32000
    assert snap.reserved_cpu_milli == 3200
    assert snap.free_cpu_milli == 28800
    assert snap.total_ram_mib == 131072
    assert snap.reserved_ram_mib == 13108
    assert snap.free_ram_mib == 117964
    assert len(snap.gpus) == 2
    assert snap.gpus[0].free_mib == 14745
    assert snap.gpus[1].free_mib == 14745

def test_successful_allocation_and_release_lifecycle(db_session):
    e3 = ResourceAllocationService()
    job = create_test_job(db_session, job_id=101, cpu=2000, ram=4096, vram=4096)

    # 1. Allocate
    vector = ResourceVector(cpu_milli=2000, ram_mib=4096, vram_mib=4096)
    result = e3.allocate(db_session, job.job_id, vector)
    assert result.outcome == AllocationOutcome.COMMITTED
    assert result.allocation_id is not None
    assert result.gpu_index in (0, 1)

    # Verify state and capacity updated
    snap = e3.get_capacity_snapshot(db_session)
    assert snap.allocated_cpu_milli == 2000
    assert snap.free_cpu_milli == 26800
    assert snap.allocated_ram_mib == 4096
    assert snap.free_ram_mib == 113868

    # Verify job state changed to 'allocated'
    updated_job = db_session.query(Job).filter(Job.job_id == 101).first()
    assert updated_job.state == "allocated"

    # Verify audit record exists
    audits = db_session.query(AllocationAudit).filter(AllocationAudit.job_id == 101).all()
    assert len(audits) == 1
    assert audits[0].action == "allocate"
    assert audits[0].outcome == "COMMITTED"

    # Verify invariant reconciliation
    recon = e3.reconcile_allocations(db_session)
    assert recon["consistent"] is True

    # 2. Release
    rel_result = e3.release(db_session, job.job_id)
    assert rel_result.outcome == ReleaseOutcome.RELEASED
    assert rel_result.released_cpu_milli == 2000
    assert rel_result.released_ram_mib == 4096
    assert rel_result.released_vram_mib == 4096

    # Verify capacity returned to 0 allocated
    snap_after = e3.get_capacity_snapshot(db_session)
    assert snap_after.allocated_cpu_milli == 0
    assert snap_after.free_cpu_milli == 28800
    assert snap_after.allocated_ram_mib == 0

    # Verify release audit recorded
    rel_audits = db_session.query(AllocationAudit).filter(
        AllocationAudit.job_id == 101, AllocationAudit.action == "release"
    ).all()
    assert len(rel_audits) == 1

def test_idempotent_release(db_session):
    e3 = ResourceAllocationService()
    job = create_test_job(db_session, job_id=102, cpu=1000, ram=2048, vram=0)
    e3.allocate(db_session, job.job_id, ResourceVector(cpu_milli=1000, ram_mib=2048, vram_mib=0))

    # First release: RELEASED
    r1 = e3.release(db_session, job.job_id)
    assert r1.outcome == ReleaseOutcome.RELEASED

    # Second release: ALREADY_RELEASED with zero capacity change
    r2 = e3.release(db_session, job.job_id)
    assert r2.outcome == ReleaseOutcome.ALREADY_RELEASED

def test_insufficient_capacity_refusal_and_rollback(db_session):
    e3 = ResourceAllocationService()
    job = create_test_job(db_session, job_id=103, cpu=30000, ram=4096, vram=0)

    # Request exceeds allocatable CPU (28800 max)
    vector = ResourceVector(cpu_milli=30000, ram_mib=4096, vram_mib=0)
    result = e3.allocate(db_session, job.job_id, vector)
    assert result.outcome == AllocationOutcome.REFUSED
    assert "Insufficient" in result.reason

    # Verify no allocation row was created
    alloc = db_session.query(Allocation).filter(Allocation.job_id == 103).first()
    assert alloc is None

    # Verify capacity was unchanged
    snap = e3.get_capacity_snapshot(db_session)
    assert snap.allocated_cpu_milli == 0

    # Verify refusal audit row was safely written
    refusal_audit = db_session.query(AllocationAudit).filter(
        AllocationAudit.job_id == 103, AllocationAudit.action == "refuse"
    ).first()
    assert refusal_audit is not None
    assert "REFUSED" in refusal_audit.outcome

def test_best_fit_gpu_selection(db_session):
    e3 = ResourceAllocationService()
    # Pre-allocate 6000 MiB on GPU 0 (res_id=3) so it has less free VRAM than GPU 1
    gpu0 = db_session.query(Resource).filter(Resource.resource_id == 3).first()
    gpu0.allocated = 6000
    db_session.commit()

    # Free on GPU 0: 16384 - 1639 - 6000 = 8745 MiB
    # Free on GPU 1: 16384 - 1639 - 0 = 14745 MiB
    # A request for 4000 MiB should select GPU 0 (best-fit: tightest fitting candidate)
    job = create_test_job(db_session, job_id=104, cpu=1000, ram=2048, vram=4000)
    res = e3.allocate(db_session, job.job_id, ResourceVector(cpu_milli=1000, ram_mib=2048, vram_mib=4000))
    assert res.outcome == AllocationOutcome.COMMITTED
    assert res.gpu_index == 0

def test_single_gpu_non_splitting_rule(db_session):
    e3 = ResourceAllocationService()
    # Each GPU has 14745 MiB allocatable. Total free across 2 GPUs = 29490 MiB.
    # A request for 20000 MiB cannot fit on any single GPU and MUST be refused.
    job = create_test_job(db_session, job_id=105, cpu=1000, ram=2048, vram=20000)
    res = e3.allocate(db_session, job.job_id, ResourceVector(cpu_milli=1000, ram_mib=2048, vram_mib=20000))
    assert res.outcome == AllocationOutcome.REFUSED
    assert "No single GPU satisfies" in res.reason
