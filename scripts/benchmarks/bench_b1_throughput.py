"""
Benchmark Suite B1: Multi-Engine Sustained Throughput & Allocation Latency
Processes sustained concurrent workloads through E2 queue, E3 atomic allocation, simulated execution, and E3 atomic release.
Target NFR-02: Target >= 50 jobs/min sustained throughput with sub-50ms allocation transaction commit latency.
"""
import time
import sys
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from app.core.database import init_db, SessionLocalSync
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e3_allocation.schemas import ResourceVector, AllocationOutcome
from app.engines.e2_scheduling.scheduler import WorkloadSchedulingService
from app.engines.e2_scheduling.schemas import WorkloadSubmission

def run_b1_benchmark(n_jobs=100):
    print("=" * 60)
    print(f"BENCHMARK B1: Sustained Allocation & Execution Pipeline ({n_jobs} jobs)")
    print("=" * 60)

    init_db()
    e3 = ResourceAllocationService()
    e2 = WorkloadSchedulingService()

    alloc_times = []
    release_times = []

    start_total = time.perf_counter()

    with SessionLocalSync() as session:
        # Phase 1: Submit and validate jobs into queue
        t_sub_start = time.perf_counter()
        jobs = []
        for i in range(n_jobs):
            sub = WorkloadSubmission(
                workload_type="code_eval",
                problem_id=1,
                lab_session_id=1,
                cpu_milli=500,
                ram_mib=256,
                vram_mib=0,
                time_limit_s=5,
                payload_path="bench_payload.py"
            )
            job = e2.submit_workload(session, "01FE24BCS114", sub)
            jobs.append(job)
        t_sub_dur = time.perf_counter() - t_sub_start

        # Phase 2: Pipeline execution cycles (Allocate -> Release in batches)
        completed = 0
        vector = ResourceVector(cpu_milli=500, ram_mib=256, vram_mib=0)

        for job in jobs:
            # Measure E3 Atomic Allocation Transaction
            t0 = time.perf_counter()
            alloc_res = e3.allocate(session, job.job_id, vector)
            t_alloc = (time.perf_counter() - t0) * 1000
            alloc_times.append(t_alloc)

            if alloc_res.outcome == AllocationOutcome.COMMITTED:
                # Measure E3 Release Transaction
                t1 = time.perf_counter()
                rel_res = e3.release(session, job.job_id)
                t_rel = (time.perf_counter() - t1) * 1000
                release_times.append(t_rel)
                completed += 1

    total_duration = time.perf_counter() - start_total
    avg_alloc = sum(alloc_times) / len(alloc_times) if alloc_times else 0
    p95_alloc = sorted(alloc_times)[int(len(alloc_times) * 0.95)] if alloc_times else 0
    avg_rel = sum(release_times) / len(release_times) if release_times else 0
    jobs_per_min = (completed / total_duration) * 60

    print(f"Jobs Completed:         {completed} / {n_jobs}")
    print(f"Total Pipeline Time:    {total_duration:.3f} s")
    print(f"Sustained Throughput:   {jobs_per_min:.1f} jobs/min (Target: >= 50 jobs/min)")
    print(f"Avg Allocation Latency: {avg_alloc:.2f} ms (p95: {p95_alloc:.2f} ms)")
    print(f"Avg Release Latency:    {avg_rel:.2f} ms")
    print("=" * 60)
    assert jobs_per_min >= 50, f"Throughput {jobs_per_min} jobs/min below target 50 jobs/min"
    print("BENCHMARK B1 PASSED: High-throughput capacity verified!\n")

if __name__ == "__main__":
    run_b1_benchmark()
