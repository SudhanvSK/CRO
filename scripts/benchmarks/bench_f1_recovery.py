"""
Benchmark Suite F1: Deterministic 4-Step Worker Recovery Protocol
Verifies worker loss detection, E1 stop-and-confirm, E3 resource release, and E2 auto-requeue (retry <= 2).
Target NFR-08: Complete recovery cycle in <= 10.0 seconds without orphan processes or leaked resource capacity.
"""
import time
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from app.core.database import init_db, SessionLocalSync
from app.models.jobs import Job
from app.models.execution import Attempt
from app.models.users import WorkerLiveness
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e3_allocation.schemas import ResourceVector
from app.engines.e2_scheduling.scheduler import WorkloadSchedulingService
from app.engines.e1_execution.stop_confirm import StopAndConfirmManager
from app.engines.e4_monitoring.heartbeat_service import HeartbeatMonitorService
from app.engines.e4_monitoring.recovery_coordinator import RecoveryCoordinator
from app.engines.e4_monitoring.state_service import StateTrackingService
from app.engines.e4_monitoring.schemas import JobState

def run_f1_recovery_benchmark():
    print("=" * 60)
    print("BENCHMARK F1: Deterministic 4-Step Worker Recovery Protocol")
    print("=" * 60)

    init_db()
    e3 = ResourceAllocationService()
    e2 = WorkloadSchedulingService()
    e1_stop = StopAndConfirmManager()
    e4_state = StateTrackingService()
    e4_hb = HeartbeatMonitorService()
    e4_rec = RecoveryCoordinator()

    # Wire recovery callbacks
    e4_rec.register_engine_callbacks(
        stop_worker_fn=e1_stop.stop_and_confirm,
        release_resources_fn=e3.release,
        requeue_job_fn=lambda j_id: e2.requeue_job(SessionLocalSync(), j_id)
    )

    with SessionLocalSync() as session:
        # Clean up prior benchmark runs
        session.query(WorkerLiveness).filter(WorkerLiveness.job_id == 9901).delete()
        session.query(Attempt).filter(Attempt.job_id == 9901).delete()
        from app.models.resources import Allocation, AllocationItem, AllocationAudit
        allocs = session.query(Allocation).filter(Allocation.job_id == 9901).all()
        for a in allocs:
            session.query(AllocationItem).filter(AllocationItem.allocation_id == a.allocation_id).delete()
        session.query(Allocation).filter(Allocation.job_id == 9901).delete()
        session.query(AllocationAudit).filter(AllocationAudit.job_id == 9901).delete()
        session.query(Job).filter(Job.job_id == 9901).delete()
        session.commit()
        e3.repair_drift(session)

        # Step 1: Create a running job with allocated resources
        job = Job(
            job_id=9901,
            user_id="01FE24BCS114",
            type_code="cpu_intensive",
            cpu_milli=2000,
            ram_mib=1024,
            vram_mib=0,
            time_limit_s=10,
            payload_path="bench_recovery.py",
            state=JobState.RUNNING.value,
            need_class=2,
            retry_count=0
        )
        session.add(job)
        session.commit()

        # Allocate resources
        alloc_res = e3.allocate(session, 9901, ResourceVector(cpu_milli=2000, ram_mib=1024, vram_mib=0))
        assert alloc_res.outcome.value == "COMMITTED"

        # Create attempt
        attempt = Attempt(job_id=9901, attempt_no=1, sandbox_name="cro_bench_worker")
        session.add(attempt)
        session.commit()

        # Register worker liveness with heartbeat set 7 seconds in past (>6s timeout)
        e4_hb.register_worker(session, attempt.attempt_id, 9901)
        stale_time = datetime.now(timezone.utc) - timedelta(seconds=7.0)
        session.query(WorkerLiveness).filter(WorkerLiveness.attempt_id == attempt.attempt_id).update(
            {"last_beat_at": stale_time}
        )
        session.commit()

        print("[T0] Worker simulated in RUNNING state with stale heartbeat (>7s ago)")

        # Start timer for recovery execution
        t_start = time.perf_counter()

        # Sweep lost workers
        lost_workers = e4_hb.sweep_lost_workers(session)
        assert len(lost_workers) >= 1
        lost = lost_workers[0]
        print(f"[T1] Worker loss detected for attempt_id={lost.attempt_id}, job_id={lost.job_id}")

        # Trigger 4-step recovery workflow
        recovered = e4_rec.recover_failed_worker(session, lost.attempt_id, lost.job_id)
        recovery_duration = time.perf_counter() - t_start

        print(f"[T2] Recovery completed in {recovery_duration:.4f} seconds (Target: <= 10.0s)")

        # Verify assertions
        assert recovered is True, "Recovery workflow failed to return True"
        assert recovery_duration <= 10.0, f"Recovery duration {recovery_duration:.2f}s exceeded 10.0s limit"

        # Check job state in database
        updated_job = session.query(Job).filter(Job.job_id == 9901).first()
        print(f"[T3] Updated Job State: {updated_job.state}")
        print(f"[T4] Updated Retry Count: {updated_job.retry_count} / 2")

        assert updated_job.state == JobState.QUEUED.value
        assert updated_job.retry_count == 1

        # Verify attempt end reason
        updated_attempt = session.query(Attempt).filter(Attempt.attempt_id == attempt.attempt_id).first()
        assert updated_attempt.end_reason == "worker_lost"

        # Verify capacity returned (no drift)
        rec = e3.reconcile_allocations(session)
        print("Reconciliation results:", rec)
        assert rec["consistent"] is True

    print("=" * 60)
    print("BENCHMARK F1 PASSED: Deterministic recovery in <= 10.0s fully verified!\n")

if __name__ == "__main__":
    run_f1_recovery_benchmark()
