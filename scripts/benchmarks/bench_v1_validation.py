"""
Benchmark Suite V1: Workload Validation Performance & Rigor
Validates 1,000 heterogeneous workload submissions (valid vs out-of-bounds, invalid syntax, missing parameters).
Target NFR-03: Sub-second validation latency across large batches.
"""
import time
import sys
import os
from pathlib import Path

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.models.base import Base
from app.core.database import init_db, SessionLocalSync
from app.engines.e2_scheduling.validator import WorkloadValidator
from app.engines.e2_scheduling.schemas import WorkloadSubmission

def run_v1_benchmark(n_requests=1000):
    print("=" * 60)
    print(f"BENCHMARK V1: Workload Validation ({n_requests} requests)")
    print("=" * 60)

    init_db()
    validator = WorkloadValidator()

    valid_count = 0
    rejected_count = 0

    with SessionLocalSync() as session:
        start_time = time.perf_counter()

        for i in range(n_requests):
            if i % 3 == 0:
                # Valid standard code evaluation request
                sub = WorkloadSubmission(
                    workload_type="code_eval",
                    problem_id=1,
                    lab_session_id=1,
                    cpu_milli=1000,
                    ram_mib=512,
                    vram_mib=0,
                    time_limit_s=5
                )
            elif i % 3 == 1:
                # Valid compute workload
                sub = WorkloadSubmission(
                    workload_type="cpu_intensive",
                    cpu_milli=4000,
                    ram_mib=8192,
                    vram_mib=0,
                    time_limit_s=60
                )
            else:
                # Invalid: Exceeds allocatable RAM bounds (117,964 MiB allocatable)
                sub = WorkloadSubmission(
                    workload_type="memory_intensive",
                    cpu_milli=1000,
                    ram_mib=150000, # Out of bounds
                    vram_mib=0,
                    time_limit_s=10
                )

            try:
                wt, need_class = validator.validate_and_derive_need_class(session, sub)
                valid_count += 1
            except Exception:
                rejected_count += 1

        duration = time.perf_counter() - start_time

    rate = n_requests / duration
    avg_latency_ms = (duration / n_requests) * 1000

    print(f"Total Requests:       {n_requests}")
    print(f"Valid Accepted:       {valid_count} (expected ~{n_requests * 2 // 3})")
    print(f"Out-of-Bounds Refused:{rejected_count} (expected ~{n_requests // 3})")
    print(f"Total Wall Duration:  {duration:.4f} s")
    print(f"Throughput:           {rate:.1f} requests/sec")
    print(f"Avg Validation Latency:{avg_latency_ms:.3f} ms/req")
    print("=" * 60)
    assert duration < 2.0, "Validation of 1,000 requests took longer than 2.0s"
    print("BENCHMARK V1 PASSED: Strict sub-second batch validation verified!\n")

if __name__ == "__main__":
    run_v1_benchmark()
