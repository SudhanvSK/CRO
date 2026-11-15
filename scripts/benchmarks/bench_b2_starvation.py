"""
Benchmark Suite B2: Priority by Need & Anti-Starvation Guard Verification
Verifies that after 60 seconds of waiting, the starving candidate is prioritized above higher-need classes (BR-10).
"""
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from app.core.database import init_db, SessionLocalSync
from app.engines.e2_scheduling.scheduler import WorkloadSchedulingService
from app.engines.e2_scheduling.schemas import SchedulingPolicy, QueueEntry

def run_b2_benchmark():
    print("=" * 60)
    print("BENCHMARK B2: 60-Second Anti-Starvation Guard (BR-10)")
    print("=" * 60)

    init_db()
    scheduler = WorkloadSchedulingService()
    scheduler.set_policy(SchedulingPolicy.PRIORITY_BY_NEED)

    now = datetime.now(timezone.utc)

    with SessionLocalSync() as session:
        from app.models.jobs import Job
        from app.models.users import User, JobStateHistory
        from app.models.execution import Attempt
        from app.models.resources import Allocation, AllocationItem, AllocationAudit

        # Clean up prior runs of jobs 901 and 902
        for j_id in [901, 902]:
            session.query(JobStateHistory).filter(JobStateHistory.job_id == j_id).delete()
            session.query(Attempt).filter(Attempt.job_id == j_id).delete()
            allocs = session.query(Allocation).filter(Allocation.job_id == j_id).all()
            for a in allocs:
                session.query(AllocationItem).filter(AllocationItem.allocation_id == a.allocation_id).delete()
            session.query(Allocation).filter(Allocation.job_id == j_id).delete()
            session.query(AllocationAudit).filter(AllocationAudit.job_id == j_id).delete()
            session.query(Job).filter(Job.job_id == j_id).delete()

        # Ensure users exist
        for uid in ["starving_student", "exam_student"]:
            if not session.query(User).filter(User.user_id == uid).first():
                session.add(User(
                    user_id=uid,
                    role="student",
                    full_name=uid.replace("_", " ").title(),
                    email=f"{uid}@kletech.ac.in",
                    password_hash="mock_hash"
                ))
        session.commit()

        j1 = Job(
            job_id=901,
            user_id="starving_student",
            type_code="cpu_intensive",
            cpu_milli=1000,
            ram_mib=512,
            vram_mib=0,
            time_limit_s=5,
            payload_path="starve.py",
            need_class=3,
            state="queued",
            submitted_at=now - timedelta(seconds=65)
        )
        j2 = Job(
            job_id=902,
            user_id="exam_student",
            type_code="cpu_intensive",
            cpu_milli=1000,
            ram_mib=512,
            vram_mib=0,
            time_limit_s=5,
            payload_path="exam.py",
            need_class=1,
            state="queued",
            submitted_at=now - timedelta(seconds=5)
        )
        session.add_all([j1, j2])
        session.commit()

        # 1. Insert starving low-priority (Class 3) job submitted 65 seconds ago
    starving_job = QueueEntry(
        job_id=901,
        user_id="starving_student",
        need_class=3,
        submitted_at=now - timedelta(seconds=65), # Waited 65s > 60s
        cpu_milli=1000,
        ram_mib=512,
        vram_mib=0,
        time_limit_s=5
    )
    scheduler.queue.insert(starving_job)

    # 2. Insert high-priority (Class 1) fresh job submitted 5 seconds ago
    fresh_exam_job = QueueEntry(
        job_id=902,
        user_id="exam_student",
        need_class=1, # Higher priority
        submitted_at=now - timedelta(seconds=5),
        cpu_milli=1000,
        ram_mib=512,
        vram_mib=0,
        time_limit_s=5
    )
    scheduler.queue.insert(fresh_exam_job)

    print("Queue State:")
    print(f"- Job #901: Need Class 3, Waited 65s (Starving)")
    print(f"- Job #902: Need Class 1, Waited 5s  (Fresh Exam)")

    with SessionLocalSync() as session:
        # Run admission cycle
        admitted_id = scheduler.run_admission_cycle(session)

    print(f"\nResult: Admitted Job #{admitted_id}")
    assert admitted_id == 901, f"Expected starving job 901 to be admitted first, but got {admitted_id}"

    # Clean up jobs at end of benchmark
    with SessionLocalSync() as session:
        from app.models.jobs import Job
        for j in session.query(Job).filter(Job.job_id.in_([901, 902])).all():
            j.state = "released"
        session.commit()

    print("=" * 60)
    print("BENCHMARK B2 PASSED: 60s Anti-Starvation Guard (BR-10) verified successfully!\n")

if __name__ == "__main__":
    run_b2_benchmark()
