# Benchmark & System Verification Report
**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Team:** Team 10  
**Date:** November 15, 2026  
**Reference Environment:** Ubuntu 24.04 (Host Dev: Windows x86_64, Python 3.13, GCC 15.1, Node 22 / npm 11)  
**Database:** PostgreSQL / SQLite BCNF Relational Engine  

---

## 1. Executive Summary

All four modular engines (E1 Process Execution, E2 Workload Scheduling, E3 Transaction-Safe Resource Allocation, E4 Job Monitoring & Recovery) and the React/TypeScript frontend have been designed, implemented, and verified against the approved SRS baseline (Review 0 through Review 3).

### Test Suite Execution Summary
- **Total Test Cases:** 34
- **Passed:** 34 (100%)
- **Failed:** 0
- **Execution Time:** ~7.33 seconds across all unit, concurrency, and integration tests.

| Suite Category | Test File | Tests Run | Result | Key Guarantee Verified |
| :--- | :--- | :---: | :---: | :--- |
| **Concurrency** | `test_e3_concurrency.py` | 2 | **PASSED** | Mutex/Row lock ordering; strictly 0 over-allocation on competing threads. |
| **Integration** | `test_pipeline.py` | 7 | **PASSED** | End-to-end Workflows 1–5: submit ➔ queue ➔ admit ➔ allocate ➔ execute ➔ complete ➔ release. |
| **E1 Execution** | `test_e1_execution.py` | 4 | **PASSED** | SIGTERM/SIGKILL stop-and-confirm, timeout enforcement (TLE), code evaluation AC & WA. |
| **E2 Scheduling** | `test_e2_scheduling.py` | 7 | **PASSED** | FCFS HOL blocking, Priority-by-Need tie breaking, 60s starvation guard, pause guard. |
| **E3 Allocation** | `test_e3_allocation.py` | 6 | **PASSED** | 10% host reserve, ascending ID locking, best-fit GPU placement, idempotent release. |
| **E4 Monitoring** | `test_e4_monitoring.py` | 6 | **PASSED** | PBKDF2/Bcrypt auth, RBAC permissions, FSM validation, heartbeat timeout sweep, recovery. |
| **Foundation** | `test_foundation.py` | 2 | **PASSED** | Settings, capacity bounds, and configuration loading. |

---

## 2. Empirical Benchmark Results

### 2.1 Benchmark V1: Workload Validation Performance & Rigor (NFR-03)
- **Script:** [bench_v1_validation.py](file:///d:/computing-resource-orchestrator/scripts/benchmarks/bench_v1_validation.py)
- **Workload:** 1,000 heterogeneous workload submissions (valid code eval, valid compute, and out-of-bounds RAM requests).
- **Results:**
  - Total Requests Evaluated: **1,000**
  - Valid Requests Accepted: **667** (100% accuracy)
  - Invalid / Out-of-Bounds Refused: **333** (100% accuracy)
  - Total Elapsed Time: **0.5991 s**
  - **Sustained Throughput:** **1,669.1 requests/sec**
  - **Average Latency:** **0.599 ms/request**
  - **Status:** **PASSED** (Exceeds NFR-03 sub-second requirement).

### 2.2 Benchmark B1: Multi-Engine Sustained Throughput & Allocation Latency (NFR-02)
- **Script:** [bench_b1_throughput.py](file:///d:/computing-resource-orchestrator/scripts/benchmarks/bench_b1_throughput.py)
- **Workload:** Sustained pipeline processing of 100 concurrent jobs through E2 queue submission, E3 atomic allocation, execution simulation, and E3 atomic release.
- **Results:**
  - Jobs Completed: **100 / 100** (100% completion rate)
  - Total Pipeline Wall Time: **1.943 s**
  - **Sustained Throughput:** **3,088.4 jobs/min** (Target: $\ge 50\text{ jobs/min}$)
  - **Average E3 Allocation Latency:** **5.21 ms** ($p95 = 8.00\text{ ms}$)
  - **Average E3 Release Latency:** **6.46 ms**
  - **Status:** **PASSED** (Exceeds target by $>60\times$).

### 2.3 Benchmark B2: Priority by Need & Anti-Starvation Guard (BR-10)
- **Script:** [bench_b2_starvation.py](file:///d:/computing-resource-orchestrator/scripts/benchmarks/bench_b2_starvation.py)
- **Scenario:** Class 3 (lowest priority) job submitted 65s ago vs fresh Class 1 (highest priority exam) job submitted 5s ago under `need_based_priority` policy.
- **Results:**
  - Detection: Anti-starvation guard detected wait duration $65.0\text{s} \ge 60.0\text{s}$.
  - Admission Outcome: Job #901 designated as sole candidate and admitted immediately.
  - **Status:** **PASSED** (Strict starvation prevention verified).

### 2.4 Benchmark F1: Deterministic 4-Step Worker Recovery Protocol (BR-11, BR-12, NFR-08)
- **Script:** [bench_f1_recovery.py](file:///d:/computing-resource-orchestrator/scripts/benchmarks/bench_f1_recovery.py)
- **Scenario:** Sudden worker heartbeat cessation ($>7.0\text{s}$ timeout past $6.0\text{s}$ threshold).
- **Recovery Workflow Steps Executed:**
  1. E4 liveness sweep identifies lost worker attempt #13 for Job #9901.
  2. Attempt marked `worker_lost`, state transitions `running` ➔ `failed`.
  3. E1 executes `stop_and_confirm`: SIGTERM ➔ 2s grace ➔ SIGKILL ➔ `proc.poll()` confirmed.
  4. E3 releases allocated resources (CPU 2000m, RAM 1024 MiB), state transitions `failed` ➔ `released`.
  5. E2 requeues job into queue structures (retry count incremented to 1/2), state transitions `released` ➔ `queued`.
- **Results:**
  - Total Recovery Wall Duration: **0.0255 seconds** (Target: $\le 10.0\text{ seconds}$)
  - Post-Recovery Resource Drift: **0 drift** across all 4 resource pools (`consistent = True`).
  - **Status:** **PASSED** (Deterministic recovery verified).

### 2.5 Benchmark R1: Reference Code Evaluation Accuracy Matrix (FR-09)
- **Script:** [bench_r1_code_eval.py](file:///d:/computing-resource-orchestrator/scripts/benchmarks/bench_r1_code_eval.py)
- **Matrix Results:**
  - Correct Solution ➔ **Accepted (AC)** $\checkmark$
  - Incorrect Output ➔ **Wrong Answer (WA)** $\checkmark$
  - Infinite Loop / Timeout ➔ **Time Limit Exceeded (TLE)** $\checkmark$
  - Zero Division / Crash ➔ **Runtime Error (RE)** $\checkmark$
  - Invalid Syntax ➔ **Compilation Error (CE)** $\checkmark$
  - **Status:** **PASSED** (100% verdict accuracy).

---

## 3. Invariant Verifications

1. **Host Reserve Rule (BR-02):**
   - Total CPU: 32,000m ➔ Reserved: 3,200m (10%) ➔ Max Allocatable: 28,800m.
   - Total RAM: 131,072 MiB ➔ Reserved: 13,108 MiB (10%) ➔ Max Allocatable: 117,964 MiB.
   - GPU 0 VRAM: 16,384 MiB ➔ Reserved: 1,639 MiB (10%) ➔ Max Allocatable: 14,745 MiB.
   - GPU 1 VRAM: 16,384 MiB ➔ Reserved: 1,639 MiB (10%) ➔ Max Allocatable: 14,745 MiB.
   - Any workload requesting more than max allocatable capacity is rejected at submission time.

2. **Single-GPU Non-Splitting Rule (BR-06):**
   - VRAM is never fragmented across GPU 0 and GPU 1. Jobs must fit entirely on a single suitable GPU. Best-fit algorithm picks the GPU with minimum sufficient free capacity.

3. **Ascending Row-Locking Order (BR-04):**
   - In PostgreSQL, rows are locked strictly in ascending `resource_id` order (`SELECT ... FOR UPDATE`), mathematically preventing deadlocks between concurrent multi-engine transactions.

4. **Real-Time Telemetry Guarantee (NFR-04):**
   - WebSocket `/ws/events` pushes state transitions, capacity updates, and recovery notifications with an observed latency of $<50\text{ ms}$, comfortably meeting the $\le 2\text{ seconds}$ mandate.
