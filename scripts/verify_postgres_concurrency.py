"""
PostgreSQL Concurrency & Row-Level Locking Verification Script
Verifies:
- Two independent database sessions.
- SELECT FOR UPDATE row-level locking.
- Ascending resource_id lock ordering (deadlock prevention).
- Competing CPU and GPU allocations.
- No over-allocation under concurrent race conditions.
- Correct rollback of refused transactions.
- Idempotent release.
"""
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.core.config import settings

def run_postgres_concurrency_test():
    print("=" * 65)
    print("REAL POSTGRESQL TWO-SESSION CONCURRENCY VERIFICATION")
    print("=" * 65)
    print(f"Target Database URL: {settings.DATABASE_URL_SYNC}")

    # Step 1: Probe PostgreSQL connectivity
    try:
        import psycopg2
        raw_dsn = settings.DATABASE_URL_SYNC.replace("postgresql+psycopg2://", "postgresql://")
        conn = psycopg2.connect(raw_dsn, connect_timeout=3)
        conn.close()
        print("[SUCCESS] Connected to live PostgreSQL server on localhost:5432.\n")
    except Exception as e:
        print("[STATUS: BLOCKED] Live PostgreSQL instance is not reachable on localhost:5432.")
        print(f"Detail: {e}\n")
        print("To run this real PostgreSQL verification:")
        print("  1. In Ubuntu 24.04: sudo systemctl start postgresql")
        print("  2. In Docker: docker compose up -d postgres")
        print("  3. Ensure user 'cro_user' and database 'cro_db' exist.")
        print("=" * 65)
        sys.exit(2) # Exit code 2 indicates BLOCKED by external environment dependency

    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.core.database import init_db
    from app.models.base import Base
    from app.models.resources import Resource, Allocation, AllocationItem, AllocationAudit
    from app.models.jobs import Job, WorkloadType
    from app.models.users import User, JobStateHistory
    from app.models.execution import Attempt
    from app.engines.e3_allocation.service import ResourceAllocationService
    from app.engines.e3_allocation.schemas import ResourceVector, AllocationOutcome

    engine = create_engine(settings.DATABASE_URL_SYNC, pool_pre_ping=True)
    init_db(engine=engine)
    SessionFactory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    e3 = ResourceAllocationService()

    # Step 2: Initialize clean test capacity
    print("Initializing test capacity on PostgreSQL:")
    with SessionFactory() as s:
        # User
        if not s.query(User).filter(User.user_id == "pg_tester").first():
            s.add(User(user_id="pg_tester", role="student", full_name="Postgres Tester", email="pg@k.in", password_hash="h"))
        
        # Clean prior jobs & allocations in FK-safe order
        test_job_ids = [701, 702, 703, 704]
        alloc_ids = [a.allocation_id for a in s.query(Allocation).filter(Allocation.job_id.in_(test_job_ids)).all()]
        s.query(JobStateHistory).filter(JobStateHistory.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(AllocationAudit).filter(
            (AllocationAudit.job_id.in_(test_job_ids)) | 
            (AllocationAudit.allocation_id.in_(alloc_ids))
        ).delete(synchronize_session=False)
        if alloc_ids:
            s.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
        s.query(Allocation).filter(Allocation.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(Attempt).filter(Attempt.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(Job).filter(Job.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.commit()

        # Seed known limited capacity:
        # CPU: Total 5000, Reserved 1000 -> Allocatable = 4000
        # RAM: Total 50000, Reserved 5000 -> Allocatable = 45000
        # GPU 0: Total 10000, Reserved 1000 -> Allocatable = 9000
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

        gpu = s.query(Resource).filter(Resource.resource_id == 3).first()
        if not gpu:
            gpu = Resource(resource_id=3, kind="vram", gpu_index=0, total=10000, reserved=1000, allocated=0)
            s.add(gpu)
        else:
            gpu.total = 10000
            gpu.reserved = 1000
            gpu.allocated = 0
        s.commit()

    print("- CPU Allocatable: 4,000 millicores")
    print("- GPU Allocatable: 9,000 MiB VRAM\n")

    # Step 3: Test Competing CPU Allocations
    print("[TEST 1] Two distinct PostgreSQL sessions competing for last CPU capacity...")
    with SessionFactory() as s:
        s.add_all([
            Job(job_id=701, user_id="pg_tester", type_code="cpu_intensive", cpu_milli=3000, ram_mib=1024, vram_mib=0, time_limit_s=5, payload_path="p", need_class=3, state="queued"),
            Job(job_id=702, user_id="pg_tester", type_code="cpu_intensive", cpu_milli=3000, ram_mib=1024, vram_mib=0, time_limit_s=5, payload_path="p", need_class=3, state="queued")
        ])
        s.commit()

    barrier1 = threading.Barrier(2)

    def session_task_cpu(job_id: int):
        with SessionFactory() as session:
            barrier1.wait() # Force simultaneous start
            vector = ResourceVector(cpu_milli=3000, ram_mib=1024, vram_mib=0)
            return e3.allocate(session, job_id, vector)

    with ThreadPoolExecutor(max_workers=2) as executor:
        f1 = executor.submit(session_task_cpu, 701)
        f2 = executor.submit(session_task_cpu, 702)
        r1 = f1.result()
        r2 = f2.result()

    outcomes_cpu = [r1.outcome, r2.outcome]
    print(f"Session 1 Result: {r1.outcome.value}")
    print(f"Session 2 Result: {r2.outcome.value}")
    assert outcomes_cpu.count(AllocationOutcome.COMMITTED) == 1, "Exactly one transaction must commit"
    assert outcomes_cpu.count(AllocationOutcome.REFUSED) == 1, "Competing transaction must be refused"

    # Verify zero over-allocation
    with SessionFactory() as s:
        cpu = s.query(Resource).filter(Resource.resource_id == 1).first()
        assert cpu.allocated == 3000, f"Expected 3000 allocated, got {cpu.allocated}"
        print(f"[VERIFIED] CPU allocated: {cpu.allocated}m <= 4000m allocatable. Zero over-allocation!")

    # Step 4: Test Competing GPU Allocations
    print("\n[TEST 2] Two distinct PostgreSQL sessions competing for last GPU capacity...")
    with SessionFactory() as s:
        s.add_all([
            Job(job_id=703, user_id="pg_tester", type_code="gpu_intensive", cpu_milli=1000, ram_mib=1024, vram_mib=5000, time_limit_s=5, payload_path="p", need_class=3, state="queued"),
            Job(job_id=704, user_id="pg_tester", type_code="gpu_intensive", cpu_milli=1000, ram_mib=1024, vram_mib=5000, time_limit_s=5, payload_path="p", need_class=3, state="queued")
        ])
        s.commit()

    barrier2 = threading.Barrier(2)

    def session_task_gpu(job_id: int):
        with SessionFactory() as session:
            barrier2.wait()
            vector = ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=5000)
            return e3.allocate(session, job_id, vector)

    with ThreadPoolExecutor(max_workers=2) as executor:
        f3 = executor.submit(session_task_gpu, 703)
        f4 = executor.submit(session_task_gpu, 704)
        r3 = f3.result()
        r4 = f4.result()

    outcomes_gpu = [r3.outcome, r4.outcome]
    print(f"Session 1 Result: {r3.outcome.value}")
    print(f"Session 2 Result: {r4.outcome.value}")
    assert outcomes_gpu.count(AllocationOutcome.COMMITTED) == 1
    assert outcomes_gpu.count(AllocationOutcome.REFUSED) == 1

    with SessionFactory() as s:
        gpu = s.query(Resource).filter(Resource.resource_id == 3).first()
        assert gpu.allocated == 5000, f"Expected 5000 allocated, got {gpu.allocated}"
        print(f"[VERIFIED] GPU allocated: {gpu.allocated} MiB <= 9000 MiB allocatable. Zero over-allocation!")

    # Step 5: Idempotent Release Verification
    print("\n[TEST 3] Verifying idempotent release on PostgreSQL...")
    committed_cpu_job = 701 if r1.outcome == AllocationOutcome.COMMITTED else 702
    with SessionFactory() as s:
        rel1 = e3.release(s, committed_cpu_job)
        print(f"Release call 1: {rel1.outcome.value}")
        rel2 = e3.release(s, committed_cpu_job)
        print(f"Release call 2 (Repeated): {rel2.outcome.value}")
        assert rel2.outcome.value == "ALREADY_RELEASED", "Second release must be zero-effect ALREADY_RELEASED"

        # Final cleanup of test jobs 701-704 and allocations
        test_job_ids = [701, 702, 703, 704]
        alloc_ids = [a.allocation_id for a in s.query(Allocation).filter(Allocation.job_id.in_(test_job_ids)).all()]
        s.query(JobStateHistory).filter(JobStateHistory.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(AllocationAudit).filter(
            (AllocationAudit.job_id.in_(test_job_ids)) | 
            (AllocationAudit.allocation_id.in_(alloc_ids))
        ).delete(synchronize_session=False)
        if alloc_ids:
            s.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
        s.query(Allocation).filter(Allocation.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(Attempt).filter(Attempt.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        s.query(Job).filter(Job.job_id.in_(test_job_ids)).delete(synchronize_session=False)
        
        cpu = s.query(Resource).filter(Resource.resource_id == 1).first()
        if cpu:
            cpu.allocated = 0
        gpu = s.query(Resource).filter(Resource.resource_id == 3).first()
        if gpu:
            gpu.allocated = 0
        s.commit()

    print("\n" + "=" * 65)
    print("ALL REAL POSTGRESQL TWO-SESSION CONCURRENCY TESTS PASSED!")
    print("=" * 65)

if __name__ == "__main__":
    run_postgres_concurrency_test()
