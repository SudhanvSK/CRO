"""
Concurrency & Race Condition Tests for Engine 3: Resource Allocation
Verifies NFR-05, NFR-06:
- Two competing jobs for the last available CPU or GPU unit.
- Exactly one succeeds, one fails / rolls back.
- Zero over-allocation events under concurrent stress.
- Consistent audit logging.
- Distinguishes SQLite table-level fallback mutex tests from PostgreSQL row locking.
"""
import pytest
import threading
from concurrent.futures import ThreadPoolExecutor
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import init_db
from app.models.base import Base
from app.models.resources import Resource, Allocation, AllocationItem, AllocationAudit
from app.models.users import User, JobStateHistory
from app.models.execution import Attempt
from app.models.jobs import Job, WorkloadType
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e3_allocation.schemas import ResourceVector, AllocationOutcome

def is_postgres_available() -> bool:
    """Helper to detect if live PostgreSQL instance is accepting connections"""
    try:
        import psycopg2
        raw_dsn = settings.DATABASE_URL_SYNC.replace("postgresql+psycopg2://", "postgresql://")
        conn = psycopg2.connect(raw_dsn, connect_timeout=1)
        conn.close()
        return True
    except Exception:
        return False

@pytest.fixture
def concurrency_db():
    """
    Thread-safe SQLite in-memory database with shared cache for fallback concurrency testing.
    NOTE: SQLite fallback uses application-level table write serialization. Real row-level 
    SELECT FOR UPDATE locking is verified in the PostgreSQL two-session test suite.
    """
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        echo=False
    )
    Base.metadata.create_all(bind=engine)
    SessionFactory = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    with SessionFactory() as session:
        # Seed test user
        user = User(
            user_id="concurrent_user",
            role="student",
            full_name="Concurrent Tester",
            email="concurrent@kletech.ac.in",
            password_hash="hash"
        )
        session.add(user)

        wt = WorkloadType(
            type_code="mixed",
            name="Mixed",
            default_need_class=3,
            max_time_limit_s=300,
            max_cpu_milli=16000,
            max_ram_mib=65536,
            max_vram_mib=14745
        )
        session.add(wt)

        # Seed capacity where only 4000 millicores CPU is allocatable
        # Total: 5000, Reserved: 1000, Allocated: 0 -> Free = 4000
        cpu = Resource(resource_id=1, kind="cpu", gpu_index=None, total=5000, reserved=1000, allocated=0)
        # RAM: 50000, Reserved: 5000, Allocated: 0 -> Free = 45000
        ram = Resource(resource_id=2, kind="ram", gpu_index=None, total=50000, reserved=5000, allocated=0)
        # 1 GPU with total 10000, reserved 1000, allocated 0 -> Free = 9000
        gpu = Resource(resource_id=3, kind="vram", gpu_index=0, total=10000, reserved=1000, allocated=0)

        session.add_all([cpu, ram, gpu])
        session.commit()

    return SessionFactory

def test_sqlite_fallback_two_jobs_competing_for_last_cpu(concurrency_db):
    """
    Fallback SQLite concurrency test (mutex serialized).
    Two threads attempt to allocate 3000 CPU millicores simultaneously when only 4000 is free.
    Both cannot succeed (3000 + 3000 = 6000 > 4000). Exactly ONE must commit, and ONE must be refused.
    Zero over-allocation permitted.
    """
    e3 = ResourceAllocationService()

    # Pre-create two job rows
    with concurrency_db() as s:
        j1 = Job(job_id=201, user_id="concurrent_user", type_code="mixed", cpu_milli=3000, ram_mib=1024,
                 vram_mib=0, time_limit_s=10, payload_path="p", need_class=3, state="queued")
        j2 = Job(job_id=202, user_id="concurrent_user", type_code="mixed", cpu_milli=3000, ram_mib=1024,
                 vram_mib=0, time_limit_s=10, payload_path="p", need_class=3, state="queued")
        s.add_all([j1, j2])
        s.commit()

    barrier = threading.Barrier(2)

    def worker_task(job_id: int):
        with concurrency_db() as session:
            barrier.wait() # Synchronize start of both threads
            vector = ResourceVector(cpu_milli=3000, ram_mib=1024, vram_mib=0)
            return e3.allocate(session, job_id, vector)

    with ThreadPoolExecutor(max_workers=2) as executor:
        f1 = executor.submit(worker_task, 201)
        f2 = executor.submit(worker_task, 202)
        r1 = f1.result()
        r2 = f2.result()

    outcomes = [r1.outcome, r2.outcome]
    assert AllocationOutcome.COMMITTED in outcomes, "At least one job must succeed"
    assert AllocationOutcome.REFUSED in outcomes, "Competing job must be refused due to insufficient capacity"
    assert outcomes.count(AllocationOutcome.COMMITTED) == 1
    assert outcomes.count(AllocationOutcome.REFUSED) == 1

    # Verify zero over-allocation
    with concurrency_db() as s:
        cpu = s.query(Resource).filter(Resource.resource_id == 1).first()
        # Exactly 3000 allocated
        assert cpu.allocated == 3000
        assert cpu.allocated <= (cpu.total - cpu.reserved)

        # Verify audit records: 1 allocate, 1 refuse
        audits = s.query(AllocationAudit).all()
        actions = [a.action for a in audits]
        assert "allocate" in actions
        assert "refuse" in actions

        recon = e3.reconcile_allocations(s)
        assert recon["consistent"] is True

def test_sqlite_fallback_two_jobs_competing_for_same_gpu(concurrency_db):
    """
    Fallback SQLite concurrency test for GPU memory.
    Two threads request 5000 MiB VRAM when only 9000 MiB is free on the single GPU.
    5000 + 5000 = 10000 > 9000. Exactly ONE must commit, and ONE must be refused.
    """
    e3 = ResourceAllocationService()

    with concurrency_db() as s:
        j1 = Job(job_id=301, user_id="concurrent_user", type_code="mixed", cpu_milli=1000, ram_mib=1024,
                 vram_mib=5000, time_limit_s=10, payload_path="p", need_class=3, state="queued")
        j2 = Job(job_id=302, user_id="concurrent_user", type_code="mixed", cpu_milli=1000, ram_mib=1024,
                 vram_mib=5000, time_limit_s=10, payload_path="p", need_class=3, state="queued")
        s.add_all([j1, j2])
        s.commit()

    barrier = threading.Barrier(2)

    def worker_task(job_id: int):
        with concurrency_db() as session:
            barrier.wait()
            vector = ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=5000)
            return e3.allocate(session, job_id, vector)

    with ThreadPoolExecutor(max_workers=2) as executor:
        f1 = executor.submit(worker_task, 301)
        f2 = executor.submit(worker_task, 302)
        r1 = f1.result()
        r2 = f2.result()

    outcomes = [r1.outcome, r2.outcome]
    assert outcomes.count(AllocationOutcome.COMMITTED) == 1
    assert outcomes.count(AllocationOutcome.REFUSED) == 1

    with concurrency_db() as s:
        gpu = s.query(Resource).filter(Resource.resource_id == 3).first()
        # Allocated was 0 + 5000 = 5000 <= 9000
        assert gpu.allocated == 5000
        assert gpu.allocated <= (gpu.total - gpu.reserved)

        recon = e3.reconcile_allocations(s)
        assert recon["consistent"] is True

@pytest.mark.skipif(not is_postgres_available(), reason="PostgreSQL not running; required for real two-session SELECT FOR UPDATE verification")
def test_postgres_two_sessions_competing_for_last_cpu():
    """
    Real PostgreSQL Two-Session Row-Level Locking Test:
    Two distinct database sessions (Session A and Session B) execute concurrent
    transactions using real SELECT FOR UPDATE row-level locking on the PostgreSQL resources table.
    Asserts:
    1. Exactly one session obtains the row lock, allocates 3000 CPU millicores, and commits.
    2. The competing session is blocked until the first transaction finishes, rechecks remaining
       capacity under row lock, safely returns REFUSED, and rolls back.
    3. Zero over-allocation on PostgreSQL.
    """
    engine = create_engine(settings.DATABASE_URL_SYNC)
    init_db(engine=engine)
    SessionFactory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    e3 = ResourceAllocationService()

    with SessionFactory() as s:
        # Ensure test user exists
        if not s.query(User).filter(User.user_id == "pg_tester").first():
            s.add(User(user_id="pg_tester", role="student", full_name="PG Tester", email="pg@k.in", password_hash="h"))
        
        # Clean any prior allocation, audit, and state history records for jobs 401 and 402 to respect FK constraints
        target_jobs = [401, 402]
        alloc_ids = [a.allocation_id for a in s.query(Allocation).filter(Allocation.job_id.in_(target_jobs)).all()]
        s.query(JobStateHistory).filter(JobStateHistory.job_id.in_(target_jobs)).delete(synchronize_session=False)
        s.query(AllocationAudit).filter(
            (AllocationAudit.job_id.in_(target_jobs)) | 
            (AllocationAudit.allocation_id.in_(alloc_ids))
        ).delete(synchronize_session=False)
        if alloc_ids:
            s.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
        s.query(Allocation).filter(Allocation.job_id.in_(target_jobs)).delete(synchronize_session=False)
        s.query(Attempt).filter(Attempt.job_id.in_(target_jobs)).delete(synchronize_session=False)
        s.query(Job).filter(Job.job_id.in_(target_jobs)).delete(synchronize_session=False)
        
        # Add fresh test jobs
        s.add_all([
            Job(job_id=401, user_id="pg_tester", type_code="cpu_intensive", cpu_milli=3000, ram_mib=1024, vram_mib=0, time_limit_s=5, payload_path="p", need_class=3, state="queued"),
            Job(job_id=402, user_id="pg_tester", type_code="cpu_intensive", cpu_milli=3000, ram_mib=1024, vram_mib=0, time_limit_s=5, payload_path="p", need_class=3, state="queued")
        ])
        
        # Configure controlled CPU and RAM capacity:
        # CPU: Total 5000, Reserved 1000 -> Allocatable = 4000
        # When two jobs simultaneously request 3000 CPU millicores (3000 + 3000 = 6000 > 4000),
        # exactly one can commit and one must be refused.
        cpu = s.query(Resource).filter(Resource.resource_id == 1).first()
        if not cpu:
            cpu = Resource(resource_id=1, kind="cpu", gpu_index=None, total=5000, reserved=1000, allocated=0)
            s.add(cpu)
        else:
            cpu.total = 5000
            cpu.reserved = 1000
            cpu.allocated = 0
            
        ram = s.query(Resource).filter(Resource.resource_id == 2).first()
        if not ram:
            ram = Resource(resource_id=2, kind="ram", gpu_index=None, total=50000, reserved=5000, allocated=0)
            s.add(ram)
        else:
            ram.total = 50000
            ram.reserved = 5000
            ram.allocated = 0
            
        s.commit()

    barrier = threading.Barrier(2)

    def session_task(job_id: int):
        # Open an independent PostgreSQL connection/session
        with SessionFactory() as session:
            barrier.wait()
            vector = ResourceVector(cpu_milli=3000, ram_mib=1024, vram_mib=0)
            return e3.allocate(session, job_id, vector)

    with ThreadPoolExecutor(max_workers=2) as executor:
        f1 = executor.submit(session_task, 401)
        f2 = executor.submit(session_task, 402)
        r1 = f1.result()
        r2 = f2.result()

    outcomes = [r1.outcome, r2.outcome]
    assert outcomes.count(AllocationOutcome.COMMITTED) == 1
    assert outcomes.count(AllocationOutcome.REFUSED) == 1

    with SessionFactory() as s:
        cpu = s.query(Resource).filter(Resource.resource_id == 1).first()
        assert cpu.allocated == 3000
        assert cpu.allocated <= (cpu.total - cpu.reserved)
        
        # Clean up test rows
        alloc_ids = [a.allocation_id for a in s.query(Allocation).filter(Allocation.job_id.in_([401, 402])).all()]
        s.query(JobStateHistory).filter(JobStateHistory.job_id.in_([401, 402])).delete(synchronize_session=False)
        s.query(AllocationAudit).filter(
            (AllocationAudit.job_id.in_([401, 402])) | 
            (AllocationAudit.allocation_id.in_(alloc_ids))
        ).delete(synchronize_session=False)
        if alloc_ids:
            s.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
        s.query(Allocation).filter(Allocation.job_id.in_([401, 402])).delete(synchronize_session=False)
        s.query(Attempt).filter(Attempt.job_id.in_([401, 402])).delete(synchronize_session=False)
        s.query(Job).filter(Job.job_id.in_([401, 402])).delete(synchronize_session=False)
        cpu.allocated = 0
        s.commit()

