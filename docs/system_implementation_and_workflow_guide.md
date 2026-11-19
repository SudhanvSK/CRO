# Computing Resource Orchestrator: Comprehensive Implementation & Workflow Guide

> **Semester Project — Team 10 (Theme 11)**  
> **System Architecture:** Single-Host Modular Engine Architecture  
> **Reference Operating Environment:** Ubuntu 24.04 (Cross-platform compatible with Windows x86_64)  
> **Last Updated:** November 2026  

---

## Table of Contents
1. [Executive Summary & Architecture Philosophy](#1-executive-summary--architecture-philosophy)
2. [The Four Core Engines Explained](#2-the-four-core-engines-explained)
   - [Engine 1: Process Execution & Control (E1)](#engine-1-process-execution--control-engine-e1)
   - [Engine 2: Workload Scheduling (E2)](#engine-2-workload-scheduling-engine-e2)
   - [Engine 3: Transaction-Safe Resource Allocation (E3)](#engine-3-transaction-safe-resource-allocation-engine-e3)
   - [Engine 4: Job Monitoring & Recovery (E4)](#engine-4-job-monitoring--recovery-engine-e4)
3. [Database Architecture & Concurrency Model](#3-database-architecture--concurrency-model)
4. [Real-Time Communication & Web Dashboard](#4-real-time-communication--web-dashboard)
5. [End-to-End Execution Workflows (Concrete Examples)](#5-end-to-end-execution-workflows-concrete-examples)
   - [Example 1: Standard Code Evaluation (`AC` Verdict)](#example-1-standard-code-evaluation-ac-verdict)
   - [Example 2: Infinite Loop & Timeout Enforcement (`TLE` Verdict)](#example-2-infinite-loop--timeout-enforcement-tle-verdict)
   - [Example 3: High-Priority Exam vs. Starving Batch Workload](#example-3-high-priority-exam-vs-starving-batch-workload)
   - [Example 4: GPU-Intensive Job & Best-Fit VRAM Allocation](#example-4-gpu-intensive-job--best-fit-vram-allocation)
   - [Example 5: Worker Process Crash & 4-Step Auto-Recovery](#example-5-worker-process-crash--4-step-auto-recovery)
   - [Example 6: User-Initiated Job Cancellation](#example-6-user-initiated-job-cancellation)
6. [Exhaustive Edge Cases & Failure Handling](#6-exhaustive-edge-cases--failure-handling)
7. [System Verification & Quick Reference Cheat Sheet](#7-system-verification--quick-reference-cheat-sheet)
8. [The Standard 10-Problem Benchmark Suite](#8-the-standard-10-problem-benchmark-suite)

---

## 1. Executive Summary & Architecture Philosophy

### The Real-World Problem
Modern educational and research computing laboratories face a difficult trade-off: students submit unpredictable, heterogeneous workloads (C/C++ code evaluations, long-running Python data analyses, and GPU-accelerated machine learning jobs) to a shared compute server. Without strict orchestration:
- One runaway job with an infinite loop can consume 100% of the host CPU.
- Concurrent jobs can race to grab RAM, causing Linux Out-Of-Memory (OOM) killer crashes.
- Low-priority student jobs can starve indefinitely while higher-need exam sessions monopolize the machine.
- Process crashes leave leaked resources behind, causing capacity drift.

### The Architectural Solution
Our project implements a **Single-Host Modular Orchestration System** divided into **Four Specialized Engines**. 
Rather than creating fragile, complex microservices with external dependencies like Kafka, Redis, or Kubernetes, all engines run within a single cohesive host runtime communicating through:
1. **A Shared Relational Database (PostgreSQL / SQLite)** with BCNF normalization, row-level locks, and partial unique indexes.
2. **Synchronous In-Memory Engine Contracts** guaranteeing zero network serialization overhead.
3. **Decoupled Background Event Loops** for admission, worker heartbeats, and host health monitoring.
4. **A Real-Time WebSocket Hub** streaming telemetry directly to a modern React web dashboard.

```
       +-------------------------------------------------------------+
       |                         USER / BROWSER                      |
       |  (Student / Faculty / Admin React Glassmorphism Dashboard)  |
       +------------------------------+------------------------------+
                                      | HTTP REST / WebSocket (/ws/events)
                                      v
       +-------------------------------------------------------------+
       |          E4: JOB MONITORING & RECOVERY ENGINE               |
       |  - Auth & RBAC (Student, Faculty, Admin)                    |
       |  - Strict FSM Lifecycle Guard (9 States)                    |
       |  - Heartbeat Tracker & Worker Loss Sweep                    |
       |  - Deterministic 4-Step Recovery Coordinator                |
       +------------------------------+------------------------------+
                                      |
                                      v
       +-------------------------------------------------------------+
       |          E2: WORKLOAD SCHEDULING ENGINE                     |
       |  - Workload Validation Bounds Check                         |
       |  - Dual Queue (FIFO Deque + Priority Min-Heap)              |
       |  - Policies: FCFS vs Priority-by-Need (Need Classes 1..5)   |
       |  - 60-Second Anti-Starvation Guard (BR-10)                  |
       +------------------------------+------------------------------+
                                      |
                                      v
       +-------------------------------------------------------------+
       |     E3: TRANSACTION-SAFE RESOURCE ALLOCATION ENGINE         |
       |  - Authoritative Capacity Owner (CPU, RAM, 2x GPUs)         |
       |  - Mandatory 10% Host Reserve Protection                    |
       |  - 13-Step Atomic Allocation (Ascending Row Locks)          |
       |  - 11-Step Idempotent Release & Drift Reconciliation        |
       +------------------------------+------------------------------+
                                      |
                                      v
       +-------------------------------------------------------------+
       |          E1: PROCESS EXECUTION & CONTROL ENGINE             |
       |  - Isolated Workspace Sandboxes                             |
       |  - GCC Compiler & Subprocess Pipeline                       |
       |  - Two-Stage Stop & Confirm Manager (SIGTERM -> SIGKILL)    |
       |  - Code Evaluator (AC, WA, TLE, RE, CE Verdicts)            |
       +-------------------------------------------------------------+
```

---

## 2. The Four Core Engines Explained

### Engine 1: Process Execution & Control Engine (E1)
* **Authoritative Code Location:** `backend/app/engines/e1_execution/`
* **Core Responsibilities:**
  1. **Workspace Sandboxing:** Creates isolated temporary working directories for each execution attempt (`attempts/sb_<attempt_id>`).
  2. **Multi-Language Compilation & Execution Pipeline:**
     - Supports **Python 3.13**, **C11 (`gcc`)**, **C++17 (`g++`)**, and **Java 21 (`javac`/`java`)**.
     - Automated compilation with standard compiler flags (e.g. `g++ -std=c++17 -O2 -Wall`) and strict compilation timeouts.
     - Fast I/O templates and standard problem runner integration.
  3. **Real OS Process ID (PID) & Host Telemetry:**
     - Spawns worker processes using Python's subprocess pipeline, capturing the actual operating system Process ID (`process_pid`) and the execution host name (`execution_host`).
     - Telemetry is recorded in the `attempts` table and broadcast live via WebSockets, allowing students and evaluators to verify the exact host process executing each attempt.
  4. **Code Evaluation & Verdict Assignment:** Evaluates submitted solutions against faculty test cases, reporting:
     - `ACCEPTED` (`AC`): All outputs match expected references exactly within limits.
     - `WRONG_ANSWER` (`WA`): Output diverges from reference.
     - `TIME_LIMIT_EXCEEDED` (`TLE`): Wall-clock time limit breached.
     - `RUNTIME_ERROR` (`RE`): Non-zero exit code (e.g., divide-by-zero, segfault).
     - `COMPILATION_ERROR` (`CE`): Compilation stage failed.
  5. **Infinite Loop & Hard Timeout Enforcement (No Worker Crashes):**
     - When student code contains runaway infinite loops (e.g. `while(a--) { a++; }`), the execution thread breaches the problem time limit (`time_limit_ms`).
     - E1 detects the hard timeout and invokes `StopAndConfirmManager`:
       $$\text{SIGTERM} \longrightarrow \text{2.0s Grace Period} \longrightarrow \text{SIGKILL} \longrightarrow \text{Process Tree Cleanup}$$
     - On Windows, process termination cascades through the JobObject or taskkill process tree (`/PID <pid> /T /F`). On Linux/POSIX, process groups receive `SIGKILL`.
     - The worker stays fully healthy, records a clean `TIME_LIMIT_EXCEEDED` (`TLE`) verdict with execution duration, and releases all locked capacity. The worker process never hangs, crashes, or registers a spurious worker failure.

---

### Engine 2: Workload Scheduling Engine (E2)
* **Authoritative Code Location:** `backend/app/engines/e2_scheduling/`
* **Core Responsibilities:**
  1. **Workload Validation:** Validates requested limits against strict physical bounds before queue entry (CPU: $100\text{m} \le c \le 8000\text{m}$; RAM: $64\text{ MiB} \le r \le 16384\text{ MiB}$; VRAM: $0 \le v \le 16384\text{ MiB}$; Time: $1\text{s} \le t \le 300\text{s}$).
  2. **Automated Need Class Derivation:**
     - **Class 1 (Evaluation & Examination):** Highest priority. Assigned automatically to formal problem evaluation submissions (`problem_id` specified) and active exam sessions.
     - **Class 2 (Interactive Sandbox & Practice):** Standard priority. Assigned to ad-hoc interactive code runs (`problem_id` null) and regular lab session practice.
     - **Class 3 (Compute & GPU Workload):** Computational simulations, batch scientific computing, and GPU tasks.
     - **Class 4 (Memory Analytics):** High-memory batch analysis and data pipelines.
     - **Class 5 (Background / Low Priority):** Unscheduled, opportunistic background tasks.
  3. **Dual-Queue Architecture:**
     - **FIFO Deque:** Used for strict First-Come, First-Served (`FCFS`) scheduling.
     - **Priority Min-Heap:** Used for `Priority by Need` scheduling, ordering candidates by `(need_class, submitted_at, job_id)`.
  4. **60-Second Anti-Starvation Guard (BR-10):**
     If the oldest job in the queue has waited $\ge 60.0$ seconds without being scheduled, the scheduler temporarily overrides need-based priorities and designates that starving job as the sole candidate for the admission cycle.
  5. **Admission Pause Guard:**
     Listens to E4 host health alerts. If the physical host is under RAM pressure, admission cycles are suspended immediately, leaving the queue intact until health is restored.

---

### Engine 3: Transaction-Safe Resource Allocation Engine (E3)
* **Authoritative Code Location:** `backend/app/engines/e3_allocation/`
* **Core Responsibilities:**
  1. **Authoritative Capacity Owner:** E3 is the sole source of truth for resource allocations. E2 holds advisory snapshots, but E3 makes the final transactional decision.
  2. **The 10% Host Reserve Protection:**
     To prevent OS starvation, 10% of total host resources are permanently reserved and non-allocatable:
     - **CPU:** 32,000 millicores total $\to$ 3,200m reserved $\to$ **28,800m allocatable**.
     - **RAM:** 131,072 MiB (128 GiB) total $\to$ 13,108 MiB reserved $\to$ **117,964 MiB allocatable**.
     - **GPU 0:** 16,384 MiB total $\to$ 1,639 MiB reserved $\to$ **14,745 MiB allocatable**.
     - **GPU 1:** 16,384 MiB total $\to$ 1,639 MiB reserved $\to$ **14,745 MiB allocatable**.
  3. **Scheduled Lab Session Dynamic Resource Accounting:**
     - Faculty can schedule lab sessions and examinations while specifying the exact compute capacity required for the cohort.
     - **Resource Presets:**
       - *Standard Lab:* 2,000m CPU (2.0 cores) • 2,048 MiB RAM
       - *Intermediate Exam:* 4,000m CPU (4.0 cores) • 4,096 MiB RAM
       - *Heavy Compute Lab:* 8,000m CPU (8.0 cores) • 8,192 MiB RAM
       - *Data Science & AI Lab:* 12,000m CPU (12.0 cores) • 16,384 MiB RAM
       - *High-Performance Cluster:* 16,000m CPU (16.0 cores) • 20,480 MiB RAM
       - *Custom:* Arbitrary faculty-specified CPU ($500\text{m} \le c \le 32,000\text{m}$) and RAM ($256\text{ MiB} \le r \le 65,536\text{ MiB}$).
     - **Dynamic Accounting in E3:**
       During the active time window ($\text{opens\_at} \le \text{now} \le \text{closes\_at}$), E3 dynamically aggregates all active session allocations and incorporates them into the authoritative resource pool:
       $$\text{Free Capacity} = \text{Total Capacity} - \text{Host Reserve} - \sum \text{Job Allocations} - \sum \text{Active Session Allocations}$$
       This dynamically shields resources for the scheduled session, preventing lower-priority cluster jobs from over-subscribing the host. As soon as the session window expires, the allocation drops automatically, restoring full free pool capacity.
  4. **Integer Accounting:** All resources use whole integer units (`cpu_milli`, `ram_mib`, `vram_mib`). Floating-point arithmetic is forbidden to prevent precision drift.
  5. **Single-GPU Non-Splitting Rule:**
     GPU memory cannot be fragmented across multiple physical GPUs. E3 uses a **Best-Fit Algorithm** that picks the GPU with the smallest remaining VRAM that still satisfies the request, minimizing memory fragmentation.
  6. **13-Step Atomic Allocation Transaction:**
     Prevents over-allocation and deadlocks during concurrent job submissions:
     1. Begin database transaction.
     2. Identify required resource rows (CPU, RAM, and suitable GPU).
     3. Lock rows using `SELECT FOR UPDATE` strictly ordered by **ascending `resource_id`** ($1 \to 2 \to 3 \to 4$).
     4. Re-check latest allocatable capacity while locks are held:
        $$\text{allocated} + \text{requested} \le \text{total} - \text{reserved}$$
     5. Select best-fit GPU (if VRAM $> 0$).
     6. If capacity is insufficient: rollback and return `REFUSED`.
     7. Increment `allocated` amounts on resource rows.
     8. Insert parent `allocations` record.
     9. Insert `allocation_items` records for each resource granted.
     10. Insert immutable `allocation_audit` log.
     11. Transition job state to `ALLOCATED`.
     12. Commit transaction.
     13. Broadcast telemetry event.
  7. **11-Step Idempotent Release Transaction:**
     Guarantees that repeated or concurrent release requests for the same job will never subtract capacity twice (`ALREADY_RELEASED` guard).
  8. **Capacity Drift Reconciliation:**
     Includes a periodic audit engine (`reconcile_allocations()`) that sums active `allocation_items` and compares them against `resources.allocated`, repairing any discrepancy automatically.

---

### Engine 4: Job Monitoring & Recovery Engine (E4)
* **Authoritative Code Location:** `backend/app/engines/e4_monitoring/`
* **Core Responsibilities:**
  1. **Authentication & RBAC:**
     - Password hashing with salted `bcrypt`.
     - 64-character cryptographically secure session tokens (`login_sessions`).
     - Roles: `Student` (submit and monitor own jobs), `Faculty` (manage problems and lab sessions), `Admin` (system-wide policy, reconciliation, pause/resume).
  2. **Append-Only State Tracking:**
     - Enforces the strict 9-state Finite State Machine:
       $$\text{START} \to \text{QUEUED} \to \text{ADMITTED} \to \text{ALLOCATED} \to \text{RUNNING} \to \text{COMPLETED} / \text{FAILED} / \text{CANCELLED} \to \text{RELEASED}$$
     - Every transition writes an immutable row to `job_state_history` with `from_state`, `to_state`, `reason`, `actor`, and UTC timestamp. Arbitrary state jumps are blocked.
  3. **Heartbeat Monitoring & Worker Loss Detection:**
     - Running workers report heartbeats every 2.0 seconds via `heartbeat_service.record_heartbeat()`.
     - An asynchronous background sweep inspects `worker_liveness` every 2.0 seconds.
     - Any worker whose heartbeat is older than **6.0 seconds** is flagged as `LOST`.
  4. **Deterministic 4-Step Recovery Protocol:**
     When a worker is declared lost, E4 coordinates:
     - **Step 1:** Mark the current attempt as failed (`end_reason="worker_lost"`).
     - **Step 2:** Call E1 to stop and terminate any leftover processes (`StopAndConfirmManager`).
     - **Step 3:** Call E3 to safely release all allocated CPU, RAM, and GPU capacity.
     - **Step 4:** If `retry_count < 2`, increment `retry_count` and requeue the job in E2 while **preserving its original submission timestamp** (so it doesn't lose its priority position). If retries are exhausted, permanently mark the job as failed.
  5. **Host Health Guard:**
     Inspects host available RAM every 5.0 seconds. If host physical memory drops below 512 MiB, admission is paused automatically.
  6. **Real Hardware Discovery & Client IP Tracking:**
     - Probes physical server host capabilities using `hardware_detector` (CPU model, core count, actual physical RAM, discrete NVIDIA GPU presence, and protected host reserve).
     - Dynamically discovers and surfaces the Central Server LAN IP (`lan_ip:8000`) for seamless network deployment across laptops.
     - Captures and records the client IP (`client_ip`) from HTTP request headers (`X-Forwarded-For` or socket connection) on every submitted job, displaying client IP provenance across monitoring and audit views.
  7. **24-Hour IST Time Synchronization Architecture:**
     - Backend guarantees all timestamps (`submitted_at`, `admitted_at`, `opens_at`, `closes_at`, `event_time`) are persisted and emitted in strict UTC ISO-8601 format with trailing `Z`.
     - Frontend formatters (`formatTime24IST`, `formatDateTime24IST`, `normalizeDate`) parse UTC inputs and render deterministic 24-hour IST timestamps (`HH:mm:ss` or `YYYY-MM-DD HH:mm`) synchronized with local system clocks, omitting ambiguous "IST" text labels for clean visual presentation.

---

## 3. Database Architecture & Concurrency Model

The system utilizes a 15-table relational schema designed to Boyce-Codd Normal Form (BCNF) specifications.

```mermaid
erDiagram
    USERS ||--o{ LOGIN_SESSIONS : "authenticates"
    USERS ||--o{ JOBS : "submits"
    USERS ||--o{ PROBLEMS : "authors"
    USERS ||--o{ LAB_SESSIONS : "schedules"
    
    PROBLEMS ||--o{ TEST_CASES : "contains"
    PROBLEMS ||--o{ JOBS : "evaluates"
    LAB_SESSIONS ||--o{ JOBS : "groups"

    JOBS ||--o{ ATTEMPTS : "executes"
    JOBS ||--o{ ALLOCATIONS : "allocates"
    JOBS ||--o{ JOB_STATE_HISTORY : "tracks"
    JOBS ||--o{ ALLOCATION_AUDIT : "audits"

    ATTEMPTS ||--o{ TEST_RESULTS : "records"
    ATTEMPTS ||--o{ WORKER_LIVENESS : "monitors"

    RESOURCES ||--o{ ALLOCATION_ITEMS : "reserves"
    ALLOCATIONS ||--o{ ALLOCATION_ITEMS : "contains"
```

### Key Schema Safety Invariants
1. **Unified Resources Table (`resources`):**
   A single table holds all system capacity:
   - Row 1: `cpu` (milli, total=32000, reserved=3200)
   - Row 2: `ram` (MiB, total=131072, reserved=13108)
   - Row 3: `vram` GPU 0 (MiB, total=16384, reserved=1639)
   - Row 4: `vram` GPU 1 (MiB, total=16384, reserved=1639)
2. **Partial Unique Indexes for Active Leases:**
   - `idx_allocations_open_job` on `allocations(job_id)` where `released_at IS NULL`: Ensures a job can never have more than one open resource allocation simultaneously.
   - `idx_attempts_open_job` on `attempts(job_id)` where `ended_at IS NULL`: Ensures a job can never have more than one active execution attempt at a time.
3. **Deadlock Elimination Strategy:**
   Whenever multiple database rows must be locked concurrently, transactions must lock rows in strictly **ascending order of primary key** (`resource_id=1`, then `2`, then `3`). Two competing transactions can never form a circular lock dependency.

---

## 4. Real-Time Communication & Web Dashboard

The web dashboard is built in **React 18, Vite, TypeScript, and Tailwind CSS** adhering to the **Glassmorphism & Tactile Depth** design language.

### Real-Time WebSocket Channel (`/ws/events`)
Clients connect with a session token. The backend orchestrator broadcasts JSON events within 500ms of any state change:
- `STATE_CHANGED`: Broadcasts when a job transitions (e.g., `admitted` $\to$ `allocated` $\to$ `running`).
- `CAPACITY_CHANGED`: Broadcasts current allocated/available percentages for CPU, RAM, and both GPUs.
- `RECOVERY_EVENT`: Alerts users when worker loss is detected and auto-recovery triggers.
- `HOST_HEALTH`: Alerts administrators if admission is paused or resumed.

### Dashboard Modules
1. **Student Workspace:**
   - Real-time resource usage gauges.
   - Code submission modal with syntax-aware configuration (CPU, RAM, GPU, Time Limit).
   - Live job execution table with live status badges (`QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`).
   - Detailed Execution Modal showing stdout, stderr, execution duration, and test case verdict breakdown.
2. **Faculty Console:**
   - Active examination and laboratory session manager (sets Need Class 1 vs 2).
   - Problem bank authoring with hidden reference test cases.
3. **Admin Command Center:**
   - Global scheduling policy toggle (`Priority by Need` $\longleftrightarrow$ `FCFS`).
   - Real-time Allocation Drift Reconciliation button (triggers E3 audit).
   - Host Health Admission Pause/Resume emergency controls.
4. **Live Telemetry & Recovery Audit Log:**
   - Real-time timeline of worker crashes, SIGTERM/SIGKILL termination events, and retry progression.

---

## 5. End-to-End Execution Workflows (Concrete Examples)

### Example 1: Standard Code Evaluation (`AC` Verdict)
*Scenario:* Student `01FE24BCS114` submits a Python solution to Problem 1 ("Sum of Two Numbers") during normal lab hours.

```mermaid
sequenceDiagram
    autonumber
    actor Student
    participant API as E4: FastAPI REST
    participant E2 as E2: Scheduler
    participant E3 as E3: Allocation
    participant E1 as E1: Execution
    participant E4 as E4: State & Heartbeat
    participant WS as WebSocket Hub

    Student->>API: POST /api/jobs (code_eval, 1000m CPU, 512 MiB RAM)
    API->>E4: Verify Session & RBAC
    API->>E2: Validate Request Limits
    E2->>E4: Transition START -> QUEUED
    E2->>E2: Insert into Priority Queue (Need Class 2)
    API-->>Student: 201 Created (job_id=101)
    
    Note over E2,E3: Admission Cycle Loop (every 500ms)
    E2->>E2: Pop Job 101 from Queue
    E2->>E4: Transition QUEUED -> ADMITTED
    E2->>E3: Request Allocation(1000m CPU, 512 MiB RAM)
    E3->>E3: Lock Rows (id 1, 2) in Ascending Order
    E3->>E3: Verify Available Capacity
    E3->>E3: Commit Allocation (alloc_id=50)
    E3->>E4: Transition ADMITTED -> ALLOCATED
    E3-->>WS: Broadcast CAPACITY_CHANGED
    
    E3->>E1: Dispatch Job 101 to Execution Supervisor
    E1->>E4: Transition ALLOCATED -> RUNNING
    E1->>E4: Register Worker (attempt_id=1)
    
    loop Every 2.0 Seconds
        E1->>E4: Send Heartbeat (attempt_id=1)
    end
    
    E1->>E1: Execute Solution against Hidden Test Cases
    E1->>E1: All Outputs Match Expected Reference
    E1->>E4: Record Verdict: ACCEPTED (AC)
    E1->>E4: Transition RUNNING -> COMPLETED
    
    E1->>E3: Release Resources (job_id=101)
    E3->>E3: Lock Allocation & Subtract Capacity
    E3->>E4: Transition COMPLETED -> RELEASED
    E3-->>WS: Broadcast CAPACITY_CHANGED
    E4-->>WS: Broadcast STATE_CHANGED(RELEASED)
    WS-->>Student: Live UI Updates: Status Badge = ACCEPTED
```

---

### Example 2: Infinite Loop & Timeout Enforcement (`TLE` Verdict)
*Scenario:* A student submits code with `while True: pass` and a 2.0-second time limit.

1. **Submission & Allocation:** Job is admitted, allocated 1,000m CPU and 512 MiB RAM, and transitions to `RUNNING`.
2. **Supervisor Monitoring:** E1 spawns the worker process and starts an active wall-clock stopwatch.
3. **Timeout Breach:** At $t = 2.05\text{s}$, E1 detects that wall-clock time exceeded `time_limit_s=2`.
4. **Stop-and-Confirm Invocation:**
   - E1 sends `SIGTERM` to the process group.
   - Waits up to 2.0s grace period. If process does not exit, sends `SIGKILL`.
   - Checks `proc.poll()` to confirm exit.
5. **Verdict Assignment:** E1 records `attempt.verdict = "Time Limit Exceeded"` and `attempt.end_reason = "timeout"`.
6. **State & Cleanup:** Job transitions `RUNNING` $\to$ `FAILED` $\to$ `RELEASED`. Resources are restored to E3 pool immediately.

---

### Example 3: High-Priority Exam vs. Starving Batch Workload
*Scenario:*
- At $t=0$, Student A submits Job 901 (Batch background job, Need Class 4).
- The compute server is temporarily 100% busy, so Job 901 waits in the queue.
- At $t=50\text{s}$, Student B submits Job 902 (Exam session problem, Need Class 1).
- At $t=55\text{s}$, some capacity frees up.
- **Normal Priority Decision:** The scheduler checks the priority heap. Job 902 (Class 1) has higher priority than Job 901 (Class 4). Job 902 is admitted first.
- **Starvation Guard Trigger (BR-10):**
  At $t=65\text{s}$, Job 901 has waited 65 seconds ($> 60.0\text{s}$). Even if more Class 1 exam jobs arrive, E2's anti-starvation guard activates:
  > *"Starvation guard triggered! Oldest job 901 has waited 65.1s. Designated as sole candidate for this cycle."*
  Job 901 is immediately promoted and admitted, preventing starvation.

---

### Example 4: GPU-Intensive Job & Best-Fit VRAM Allocation
*Scenario:* A student submits a deep learning script requesting 8,000 MiB VRAM.
- **Host GPU State:**
  - GPU 0: 16,384 MiB total, 1,639 MiB reserved, 6,000 MiB allocated $\to$ **8,745 MiB available**.
  - GPU 1: 16,384 MiB total, 1,639 MiB reserved, 2,000 MiB allocated $\to$ **12,745 MiB available**.
- **Allocation Logic:**
  - Both GPUs have enough VRAM ($\ge 8,000\text{ MiB}$).
  - E3's **Best-Fit Algorithm** calculates remaining headroom:
    - GPU 0 remaining after allocation: $8,745 - 8,000 = 745\text{ MiB}$.
    - GPU 1 remaining after allocation: $12,745 - 8,000 = 4,745\text{ MiB}$.
  - E3 selects **GPU 0** because it minimizes leftover fragmented space ($745 < 4,745$), preserving the larger contiguous block on GPU 1 for subsequent larger jobs.
- **Single-GPU Rule Check:** E3 verifies that the entire 8,000 MiB is placed on GPU 0. Splitting across GPU 0 and GPU 1 is strictly disallowed.

---

### Example 5: Worker Process Crash & 4-Step Auto-Recovery
*Scenario:* A C++ solution triggers a kernel segmentation fault or process termination without sending clean exit signals.

```
[Time = 0.0s] Worker process starts (attempt_id=1, job_id=500). Status: ALIVE.
[Time = 2.0s] Normal heartbeat received by E4.
[Time = 3.5s] Worker segfaults and terminates abruptly.
[Time = 6.0s] Worker has sent no heartbeat for 4.0s (still within 6s grace).
[Time = 8.1s] E4 heartbeat sweep runs:
              Current Time - Last Beat = 6.1s (> 6.0s threshold).
              -> Worker flagged as LOST.
              
[Time = 8.12s] STEP 1: E4 marks attempt 1 ended with end_reason='worker_lost'.
[Time = 8.13s] STEP 2: E4 calls E1 StopAndConfirmManager to kill any dangling child processes.
[Time = 8.14s] STEP 3: E4 calls E3 to release CPU, RAM, and GPU capacity back to pool.
[Time = 8.15s] STEP 4: E4 inspects job.retry_count (currently 0 < 2):
              - Increments retry_count = 1.
              - Transitions job state from RELEASED -> QUEUED.
              - E2 inserts job back into queue preserving its original submitted_at timestamp.
              - Total recovery cycle completed in 0.03 seconds!
              
[Time = 9.0s] Next admission cycle admits Job 500 as attempt 2.
```

---

### Example 6: User-Initiated Job Cancellation
*Scenario:* A student realizes they submitted the wrong file and clicks **Cancel** in the web dashboard.
- **Case A: Job is `QUEUED`:**
  - E2 immediately removes the entry from the queue.
  - Job transitions `QUEUED` $\to$ `CANCELLED` $\to$ `RELEASED`. No resources were locked, so no allocation release is needed.
- **Case B: Job is `RUNNING`:**
  - API issues a cancellation request to E4.
  - E1 invokes `StopAndConfirmManager` to terminate the worker process immediately.
  - Job transitions `RUNNING` $\to$ `CANCELLED`.
  - E3 releases allocated resources back to the pool.
  - Job transitions `CANCELLED` $\to$ `RELEASED`.

---

## 6. Exhaustive Edge Cases & Failure Handling

| # | Edge Case Scenario | Potential Catastrophe | Orchestration Defense Mechanism |
|---|---|---|---|
| **EC-01** | **Head-of-Line (HOL) Blocking in FCFS** | Front-of-queue job requests 16 GB RAM when only 8 GB is free. All smaller jobs behind it are blocked indefinitely. | In `Priority by Need` mode, the scheduler skips blocked candidates to admit smaller fitting jobs. In strict `FCFS`, HOL blocking is explicitly enforced per specification until resources free up. |
| **EC-02** | **Concurrent Allocation Race** | Two jobs simultaneously request the final 500m CPU. Both read "500m free" and over-allocate to 1000m. | E3 uses `SELECT FOR UPDATE` on the unified `resources` table. Locks are acquired in **strictly ascending `resource_id` order**. The second transaction is blocked until the first commits, at which point capacity re-check safely returns `REFUSED`. |
| **EC-03** | **Double-Release / Idempotency Attack** | Two concurrent network requests call `/release` for the same job, refunding double the resources to the host. | E3 uses an atomic `ALREADY_RELEASED` guard. It queries the allocation where `released_at IS NULL` with an exclusive row lock. The second caller finds no open allocation and exits with zero-effect. |
| **EC-04** | **Stale Heartbeat from Dead Worker** | A delayed heartbeat arrives from an attempt that was already declared `LOST`. | `HeartbeatMonitorService` verifies `WorkerLiveness.status == WorkerStatus.ALIVE`. If status is `LOST` or `TERMINATED`, the late heartbeat is discarded and returns `False`. |
| **EC-05** | **Retry Exhaustion (3rd Failure)** | A buggy submission crashes continuously, entering an infinite requeue loop. | E4 enforces `retry_count < 2`. After 2 retries (3 total attempts), the recovery coordinator permanently flags the job as `FAILED` $\to$ `RELEASED`, preventing infinite retry loops. |
| **EC-06** | **Physical Host RAM Exhaustion** | Background processes or memory leaks push physical host memory below 512 MiB. | E4's `HostHealthGuard` checks physical RAM every 5.0s. If available memory drops below 512 MiB, admission is paused automatically, holding all queued workloads until memory is freed. |
| **EC-07** | **Zero Allocation Refusal & Rollback** | Job requests CPU, RAM, and GPU. CPU and RAM succeed, but GPU has insufficient VRAM. | Atomic database transaction. If GPU allocation fails, the entire transaction rolls back via `session.rollback()`. CPU and RAM allocations are discarded cleanly; no partial allocation ever occurs. |
| **EC-08** | **Windows vs. Linux Subprocess Compatibility** | Windows GCC appends `.exe` automatically, breaking standard UNIX path checks. | E1 probes both `bin_path` and `bin_path.with_suffix('.exe')` to ensure compilation and execution run identically on Windows and Ubuntu 24.04. |
| **EC-09** | **FastAPI Asyncio Loopback Isolation** | Windows Proactor IOCP loopback socket creation fails inside restricted sandboxes. | The test suite, server, and benchmarks support explicit loopback configuration, running clean in standard and bypass execution modes without async hangs. |

---

## 7. System Verification & Quick Reference Cheat Sheet

### Core State Reference
| State | Description | Permitted Next States |
|---|---|---|
| `START` | Workload validated and accepted by API | `QUEUED` |
| `QUEUED` | Waiting in scheduling queue | `ADMITTED`, `CANCELLED` |
| `ADMITTED` | Selected by scheduler for current cycle | `ALLOCATED`, `QUEUED` (if E3 refuses) |
| `ALLOCATED`| E3 committed CPU, RAM, GPU capacity | `RUNNING`, `CANCELLED` |
| `RUNNING`  | Worker executing in isolated sandbox | `COMPLETED`, `FAILED`, `CANCELLED` |
| `COMPLETED`| Finished execution cleanly (e.g. `AC`) | `RELEASED` |
| `FAILED`   | Timed out, crashed, or non-zero exit | `RELEASED` |
| `CANCELLED`| Terminated by user or administrator | `RELEASED` |
| `RELEASED` | E3 released all capacity back to pool | `QUEUED` (Auto-recovery retry only) |

### User Role Permissions
| Action | Student | Faculty | Administrator |
|---|:---:|:---:|:---:|
| Submit Workloads (`code_eval`, `cpu_intensive`, `gpu_training`) | Yes | Yes | Yes |
| View Own Jobs & Detailed Test Verdicts | Yes | Yes | Yes |
| Cancel Own Eligible Jobs | Yes | Yes | Yes |
| Manage Examination & Lab Sessions | No | Yes | Yes |
| Create Problems & Hidden Test Cases | No | Yes | Yes |
| Toggle Global Scheduling Policy (`Priority` vs `FCFS`) | No | No | Yes |
| Trigger Allocation Reconciliation & Drift Repair | No | No | Yes |
| Emergency Pause / Resume Admission | No | No | Yes |

### CLI Commands for Verification
```powershell
# 1. Start the Backend API & Orchestrator
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload

# 2. Start the Frontend React Web Dashboard
cd frontend
npm run dev

# 3. Run the Automated Test Suite (All 34 Tests)
python -m pytest backend/tests -v

# 4. Run All 5 Empirical Benchmarks
python scripts/benchmarks/bench_v1_validation.py
python scripts/benchmarks/bench_b1_throughput.py
python scripts/benchmarks/bench_b2_starvation.py
python scripts/benchmarks/bench_f1_recovery.py
python scripts/benchmarks/bench_r1_code_eval.py
```

### Pre-Seeded Default Accounts
- **Student:** `01FE24BCS114` / `StudentPassword123`
- **Faculty:** `faculty1` / `FacultyPassword123`
- **Administrator:** `admin` / `AdminPassword123`

---

## 8. Complete Live Demonstration Guide

This section provides exact, reproducible steps for demonstrating the Computing Resource Orchestration System to evaluators, faculty, or technical reviewers.

Two complete demonstration modes are supported:
1. **Mode A: Multi-Laptop Demonstration (Real Physical Laptops over Wi-Fi / LAN)**
2. **Mode B: Multi-Terminal Demonstration (Single Laptop Simulating Multiple Clients)**

```
+---------------------------------------------------------------------------------------------------------+
|                                    CRO DEMONSTRATION ARCHITECTURE                                       |
|                                                                                                         |
|     [REMOTE / CLIENT LAPTOP 1]        [REMOTE / CLIENT LAPTOP 2]        [REMOTE / CLIENT LAPTOP 3]      |
|     (or VS Code Terminal 4)           (or VS Code Terminal 5)           (or VS Code Terminal 6)         |
|     Student A (Exam Workload)         Student B (Lab Workload)          Student C (Batch Workload)      |
|     Submits 1 Core, 512 MiB           Submits 2 Cores, 1024 MiB         Submits 4 Cores, 2048 MiB       |
|               |                                 |                                 |                     |
|               +---------------------------------+---------------------------------+                     |
|                                                 | (HTTP REST + WebSocket)                               |
|                                                 v                                                       |
|                                     [CENTRAL SERVER LAPTOP]                                             |
|                                     Host: LAPTOP-PBEEMB5G (e.g. 192.168.29.184)                        |
|                                                                                                         |
|       [FastAPI Backend :8000]                 [React Frontend :5173]               [PostgreSQL :5432]   |
|       - E1: Worker Process Execution          - Glassmorphism & Depth UI           - Authoritative DB   |
|       - E2: Dual-Queue Scheduler              - Real-Time Hardware Gauges          - Row Locks (E3)     |
|       - E3: Transaction-Safe Allocation       - Light / Dark Theme Toggle          - 15 BCNF Tables     |
|       - E4: Heartbeats & Recovery Coordinator - Live Sub-2s WebSocket Stream       - Audit Ledger       |
|       - Dynamic Hardware Discovery            - Client IP Attribution                                   |
+---------------------------------------------------------------------------------------------------------+
```

---

### Part 1: Multi-Laptop Demonstration (Same Local Wi-Fi Network)

In this configuration, your laptop acts as the **Central Server**, and other team members' or reviewers' laptops act as **Clients**.

#### 1. What Needs to Be on the Other (Client) Laptops?
- **Zero Heavy Dependencies:** Client laptops **do NOT** need PostgreSQL, Python backend, Node.js, Vite, or GCC/G++ compilers.
- **Option 1 (Web Browser - Zero Install):** Any modern browser (Google Chrome, Microsoft Edge, Mozilla Firefox, Safari).
- **Option 2 (CLI Terminal Simulator - Python Stdlib Only):** Python 3.8+ (standard library only; uses built-in `urllib` and `json`, zero extra `pip` packages).

#### 2. Central Server Setup (Your Laptop)
1. **Connect to Local Network:** Ensure your laptop and all client laptops are connected to the **same Wi-Fi router or mobile hotspot**.
2. **Find Your Server LAN IP Address:**
   Run in PowerShell:
   ```powershell
   ipconfig | Select-String "IPv4 Address"
   ```
   *(Example output: `IPv4 Address. . . . . . . . . . . : 192.168.29.184`)*
3. **Configure Windows Firewall (If prompted):** Allow incoming TCP connections on ports `8000` (Backend API) and `5173` (Frontend).
4. **Configure PostgreSQL Database:**
   Ensure PostgreSQL 18 is running and user `cro_user` exists:
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE USER cro_user WITH PASSWORD 'cro_password' SUPERUSER; CREATE DATABASE cro_db OWNER cro_user;"
   ```
5. **Start Central Server Backend:**
   In Terminal 1 (from repository root):
   ```powershell
   uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
   ```
   *Expected output confirms dynamic hardware detection (e.g. 16 cores, 16,024 MiB RAM, 10% reserve, 0 GPUs), and background loops started.*
6. **Start React Frontend Dashboard:**
   In Terminal 2:
   ```powershell
   cd frontend
   npm run dev -- --host 0.0.0.0 --port 5173
   ```
   *Frontend is now bound to all network interfaces.*

#### 3. Connecting and Demonstrating from Client Laptops

##### Client Laptop A (Student Exam Workload):
1. Open browser to: `http://192.168.29.184:5173` *(replace with your Server LAN IP)*.
2. Sign in as `01FE24BCS114` with password `StudentPassword123`.
3. Notice the top navigation bar displays:
   - Green WebSocket status: `LIVE`
   - Server Identity chip: `LAPTOP-PBEEMB5G (192.168.29.184)`
4. Click **Submit Workload**:
   - Workload Category: `Code Evaluation (code_eval)`
   - Problem: `Addition of Two Numbers`
   - Resources: `1000 mCPU (1 Core)`, `512 MiB RAM`, `5s Timeout`
   - Click **Submit Workload**.
5. Observe:
   - Job is instantly submitted to Server `192.168.29.184`.
   - Client IP column in the table displays the client's actual Wi-Fi IP address (e.g. `192.168.29.50`).
   - Job transitions `QUEUED` $\to$ `ADMITTED` $\to$ `ALLOCATED` $\to$ `RUNNING` $\to$ `COMPLETED` (`AC`).

##### Client Laptop B (Simultaneous Resource Contention):
1. On a second laptop (or second browser tab), log in as `faculty1` with password `FacultyPassword123` or student `01FE24BCS034`.
2. Submit a Compute-Intensive workload requesting `4000 mCPU` and `4096 MiB RAM`.
3. Observe on the projector / Server screen:
   - CPU and RAM gauges update simultaneously in real time.
   - The WebSocket Event Feed logs events from both client IPs simultaneously with zero race conditions.

---

### Part 2: Multi-Terminal Demonstration (Single Laptop Simulating Multiple Clients)

You can demonstrate the entire multi-client orchestration architecture from a single laptop using **VS Code Terminals 1 to 6**.

```
+-----------------------------------------------------------------------------------------+
|                                    VS CODE TERMINALS                                    |
|                                                                                         |
|  [TERMINAL 1]            [TERMINAL 2]            [TERMINAL 3]                           |
|  PostgreSQL 18           FastAPI Backend         Vite Frontend                          |
|  Database Service        Orchestrator Engines    Glassmorphism Dashboard                |
|  Port 5432               Port 8000               Port 5173                              |
|                                                                                         |
|  [TERMINAL 4]            [TERMINAL 5]            [TERMINAL 6]                           |
|  Client A (Exam)         Client B (Lab)          Client C (Contention Batch)            |
|  Student 01FE24BCS114    Student 01FE24BCS034    Student 01FE24BCS005                   |
|  Submits 1000m / 512M    Submits 2000m / 1024M   Submits 8000m / 8192M                  |
+-----------------------------------------------------------------------------------------+
```

#### Terminal-by-Terminal Execution Guide

##### Terminal 1: Database Setup
Ensure PostgreSQL has the project user and database:
```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE USER cro_user WITH PASSWORD 'cro_password' SUPERUSER; CREATE DATABASE cro_db OWNER cro_user;"
```

##### Terminal 2: Central Server Backend
```powershell
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
```
*Verify output:*
- Hardware detected: 16 Cores, 16,024 MiB physical RAM, 10% reserve.
- Background loops started: 500ms admission cycle, 1.0s liveness sweep, 5.0s host health check.

##### Terminal 3: Vite Frontend Dashboard
```powershell
cd frontend
npm run dev
```
*Note: Vite is configured with `host: true` and will bind to `0.0.0.0:3000`, printing both Local (`http://localhost:3000`) and Network (`http://<SERVER_LAN_IP>:3000`). Keep this dashboard visible throughout the demo.*

##### Terminal 4: Client A Simulator (Student 1 / Code Evaluation)
In a new VS Code terminal:
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-A" --user 01FE24BCS114 --password StudentPassword123 --auto-submit --cpu 1000 --ram 512 --type code_eval
```
*What happens:*
- Authenticates securely with E4 and receives JWT session token.
- Dispatches code evaluation request.
- Terminal streams state transitions: `QUEUED` $\to$ `ADMITTED` $\to$ `ALLOCATED` $\to$ `RUNNING` $\to$ `COMPLETED`.
- Browser dashboard immediately reflects the state changes and test results (`Accepted`, 2/2 test cases passed).

##### Terminal 5: Client B Simulator (Student 2 / Compute Workload)
In a new VS Code terminal:
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-B" --user 01FE24BCS034 --password StudentPassword123 --auto-submit --cpu 2000 --ram 1024 --type cpu_intensive
```
*What happens:*
- Runs concurrently alongside Client A.
- E3 locks candidate rows in ascending `resource_id` order.
- On the dashboard, CPU Gauge increases to reflect both allocations.

##### Terminal 6: Client C Simulator (Batch Resource Contention & Starvation Guard)
In a new VS Code terminal:
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-C" --user 01FE24BCS005 --password StudentPassword123 --auto-submit --cpu 8000 --ram 8192 --type memory_intensive
```
*What happens:*
- Client C requests heavy capacity.
- If existing jobs consume available allocatable capacity, Client C waits in the E2 queue.
- As soon as Client A and B complete, E3 executes idempotent release, and E2's 500ms admission cycle automatically admits Client C without manual intervention.

---

### Part 3: Step-by-Step Live Demonstration Playbook

#### Demonstration Mode 1: Multiple Laptops on the Same Network (LAN / Wi-Fi)

This mode demonstrates true distributed multi-device orchestration across actual physical laptops.

```
       +--------------------------------------------------------------+
       |           LOCAL AREA NETWORK (Wi-Fi: e.g. 192.168.29.x)      |
       +------------------------------+-------------------------------+
                                      |
       +------------------------------+-------------------------------+
       | HOST LAPTOP (Server)                                         |
       | - Discovered LAN IP: 192.168.29.184                          |
       | - PostgreSQL 18 on port 5432                                 |
       | - Backend Server on port 8000 (0.0.0.0)                      |
       | - Frontend UI Server on port 3000 (0.0.0.0)                  |
       +--------------+-------------------------------+---------------+
                      |                               |
       +--------------v---------------+ +-------------v---------------+
       | CLIENT LAPTOP 1 (Student A)  | | CLIENT LAPTOP 2 (Student B) |
       | Browser:                     | | Browser:                    |
       | http://192.168.29.184:3000   | | http://192.168.29.184:3000  |
       | (Zero software install!)     | | (Zero software install!)    |
       | Logs in as 01FE24BCS114      | | Logs in as 01FE24BCS034     |
       +------------------------------+ +-----------------------------+
```

##### Step 1.1: Prepare Host Laptop (Server)
1. Find your Server LAN IP (e.g., `192.168.29.184` via `ipconfig` or running `python -c "from app.core.hardware.hardware_detector import get_hardware_info; print(get_hardware_info().lan_ip)"`).
2. Start PostgreSQL 18 service (default port 5432).
3. Start the Orchestrator Backend:
   ```powershell
   uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
   ```
4. Start the Frontend Dev Server:
   ```powershell
   cd frontend
   npm run dev
   ```
   *(Vite output will state: `Network: http://192.168.29.184:3000/`)*
5. **Firewall Note:** Ensure Windows Defender Firewall allows incoming connections on port `8000` and port `3000` on Private/Home networks.

##### Step 1.2: Client Laptop Submission via Web UI (Recommended — Zero Installation)
1. On any other laptop connected to the same Wi-Fi, open Google Chrome, Edge, or Safari.
2. Enter the URL:
   ```
   http://192.168.29.184:3000
   ```
3. Login using student credentials:
   - **Username:** `01FE24BCS114`
   - **Password:** `StudentPassword123`
4. Click **"Submit Workload"** in the top right:
   - Select **Category:** `Code Evaluation`
   - Select **CPU:** `1 Core (1,000 m)`
   - Select **RAM:** `512 MB (512 MiB)`
   - Select **Active Duration:** `6s (Evaluation Execution)`
   - Click **"Submit Workload to Orchestrator"**.
5. **Observe Real-Time Popup:**
   - The Job Detail Modal opens instantly.
   - Watch the animated 5-stage pipeline transition dynamically:
     $$\text{QUEUED} \longrightarrow \text{ADMITTED} \longrightarrow \text{ALLOCATED} \longrightarrow \text{RUNNING} \longrightarrow \text{COMPLETED}$$
   - The modal shows live logs, execution metrics, and verdict (`Accepted (AC)`).
6. **Observe on Host Laptop Screen:**
   - Look at the Host Laptop's screen on the **Live Monitor** or **Admin Dashboard**.
   - The job appears at the top of the table.
   - The table shows the **exact Client IP** of the student laptop (e.g. `192.168.29.201`)!

##### Step 1.3: Client Laptop Submission via Python CLI Simulator (Optional)
If the student laptop has Python installed:
```powershell
python scripts/client_simulator.py --server http://192.168.29.184:8000 --client-id "Laptop-2" --user 01FE24BCS034 --password StudentPassword123 --auto-submit --cpu 1500 --ram 1024 --type code_eval
```

---

#### Demonstration Mode 2: Multi-Terminal Simulation on Single Laptop

If presenting alone or without secondary laptops, open 4 to 6 terminal panes side-by-side inside VS Code or Windows Terminal:

##### Step 2.1: Terminal Windows Layout
- **Terminal 1 (Backend Host):**
  ```powershell
  uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
  ```
- **Terminal 2 (Frontend UI):**
  ```powershell
  cd frontend
  npm run dev
  ```
- **Terminal 3 (Student A Simulator - 01FE24BCS114):**
  ```powershell
  python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-A" --user 01FE24BCS114 --password StudentPassword123 --auto-submit --cpu 1000 --ram 512 --type code_eval
  ```
- **Terminal 4 (Student B Simulator - 01FE24BCS034):**
  ```powershell
  python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-B" --user 01FE24BCS034 --password StudentPassword123 --auto-submit --cpu 2000 --ram 1024 --type cpu_intensive
  ```
- **Terminal 5 (Student C Simulator - Heavy Contention Batch):**
  ```powershell
  python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-C" --user 01FE24BCS005 --password StudentPassword123 --auto-submit --cpu 8000 --ram 4096 --type memory_intensive
  ```

##### Step 2.2: Side-by-Side Browser View
Open two browser windows side by side:
- **Left Window:** Logged in as `admin` (`AdminPassword123`) on `http://localhost:3000/monitoring`
  - Watch the real-time capacity gauges (CPU %, RAM MB) rise and fall synchronously with terminal executions.
  - Watch the WebSocket live event ticker scroll at the bottom.
- **Right Window:** Logged in as `01FE24BCS114` (`StudentPassword123`) on `http://localhost:3000/student`
  - Click "Submit Workload", select preset, submit.
  - Inspect the real-time popup updating through its 5 lifecycle stages without closing or refreshing!

---

#### Demonstration Mode 3: Role & Problem Management Demonstrations

##### 1. Faculty Role Demonstration (`faculty1` / `FacultyPassword123`):
1. Log in as `faculty1`.
2. Navigate to **Faculty Dashboard** (`/faculty`).
3. **Student Roster Management:**
   - Click the **"Student Roster"** tab.
   - Click **"Enroll Student"**: Enter USN `01FE24BCS999`, Name `Arjun Patel`, email `arjun@kletech.ac.in`, password `StudentPassword123`.
   - Click **"Register Student"**. The student is immediately registered and can now log in.
   - Notice the **Delete (Trash)** button beside each student row to remove student access and cascade old workloads.
4. **Problems & Test Cases Management:**
   - Click the **"Problems & Test Cases"** tab.
   - Click **"View Test Cases"** on Problem 101 ("Two Sum Array Target").
   - A dedicated drawer pops up showing all sample and hidden evaluation test cases, input parameters, and expected output.
   - Click **"Add Test Case"** to upload or define new test cases directly.
   - Notice the **Delete (Trash)** button to delete individual test cases or entire problem specifications.

##### 2. Administrator Platform Controls (`admin` / `AdminPassword123`):
1. Log in as `admin`.
2. Navigate to **Administrator Controls** (`/admin`).
3. **Platform Controls Tab:**
   - Switch scheduling policy between `First-Come First-Served` and `Priority by Need` with 1 click.
   - Pause and resume admissions to verify E4 health guard protection.
   - Click **"Run Reconciliation Audit"** to execute E3 transactional verification across all database resource rows (confirms 0 drift).
4. **User Management Tab:**
   - View all registered accounts across roles (`student`, `faculty`, `admin`).
   - Click **"Add User"** to create new Faculty or Student accounts.
   - Delete test accounts (with full cascade cleanup of test submissions).
5. **Cluster Workloads Tab:**
   - View all submitted workloads across the entire cluster.
   - Delete stale, completed, or failed workloads using the red Trash button.

---

### Part 4: Running the Real PostgreSQL Concurrency Test

With PostgreSQL 18 running on port 5432, you can run the authoritative two-session PostgreSQL row-locking test:

```powershell
python -m pytest backend/tests/concurrency/test_e3_concurrency.py -v
```

Or run the standalone concurrency verification script:
```powershell
python scripts/verify_postgres_concurrency.py
```

*Expected Verification Output:*
- Two independent PostgreSQL database sessions connect simultaneously.
- Both issue concurrent transactions attempting to allocate competing resources.
- Strict `SELECT FOR UPDATE` ascending row-level locking serializes access.
- Exactly one transaction commits; competing transaction safely returns `REFUSED` with clean rollback.
- **Zero over-allocation on PostgreSQL.**

---

### Key Visual Features to Show Evaluators in the UI:
1. **Light / Dark Mode Switch:** Click the Sun/Moon icon in the top navbar to showcase tactile glass surfaces in both modes.
2. **Server Hardware Card:** Shows discovered specs (Intel Core i7-1360P, 16 Cores, 16 GB RAM, 0 discrete GPUs).
3. **4-Engine Tabs:** Click through `E1: Execution`, `E2: Scheduling`, `E3: Allocation`, and `E4: Recovery` on the Live Monitor page.
4. **Live Event Stream Ticker:** Shows sub-2s WebSocket event messages sliding in at the bottom right.
5. **Client IP Tracking:** Open Job Details to demonstrate that the server records and displays the IP address of the laptop that submitted each workload.
6. **Active Lab Session Dynamic Reservation:** Observe the live allocation banner in the Live Monitor dynamically shielding CPU and RAM when a scheduled session window is active.
7. **Precise 24-Hour Synchronization:** All submitted and completed timestamps match the physical system clock in 24-hour format.

---

## 8. The Standard 10-Problem Benchmark Suite

To facilitate reproducible academic evaluations and demonstrations without complex external coding problem imports, the Orchestrator seeds a standardized suite of **10 clean, introductory programming problems**. Each problem contains exactly **3 test cases** (1 public sample case and 2 evaluation test cases) persisted both in the relational database (`problems`, `test_cases`) and as clean text files under `storage/problems/<id>/case<n>_in.txt` and `case<n>_out.txt`.

| Problem ID | Title | Description | Time / RAM Limit | Test Case 1 (Sample) | Test Case 2 | Test Case 3 |
|---|---|---|---|---|---|---|
| **#1** | **Addition of Two Numbers** | Read two space-separated integers and print their sum. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `4 7` $\to$ `11` | `150 350` $\to$ `500` | `22 3` $\to$ `25` |
| **#2** | **Maximum of Three Numbers** | Read three space-separated integers and print the maximum. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `3 7 5` $\to$ `7` | `100 25 80` $\to$ `100` | `-5 -1 -9` $\to$ `-1` |
| **#3** | **Check Even or Odd** | Read an integer; print `Even` if divisible by 2, else `Odd`. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `4` $\to$ `Even` | `7` $\to$ `Odd` | `0` $\to$ `Even` |
| **#4** | **Factorial of a Number** | Read non-negative integer $N$ ($0 \le N \le 12$); print $N!$. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `5` $\to$ `120` | `0` $\to$ `1` | `4` $\to$ `24` |
| **#5** | **Reverse a String** | Read a single word and print the reversed string. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `hello` $\to$ `olleh` | `orchestrator` $\to$ `rotartsehcro` | `radar` $\to$ `radar` |
| **#6** | **Sum of Digits** | Read a positive integer and print the sum of its digits. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `1234` $\to$ `10` | `99` $\to$ `18` | `505` $\to$ `10` |
| **#7** | **Palindrome Number Checker** | Read an integer; print `true` if palindrome, else `false`. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `121` $\to$ `true` | `123` $\to$ `false` | `1221` $\to$ `true` |
| **#8** | **Count Vowels in a Word** | Read lowercase word; print count of vowels (`a, e, i, o, u`). | $2,000\text{ ms}$ / $256\text{ MiB}$ | `apple` $\to$ `2` | `rhythm` $\to$ `0` | `education` $\to$ `5` |
| **#9** | **Multiplication Table (First 5)** | Read integer $N$; print $N \times 1$ through $N \times 5$ space-separated. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `3` $\to$ `3 6 9 12 15` | `7` $\to$ `7 14 21 28 35` | `10` $\to$ `10 20 30 40 50` |
| **#10** | **Leap Year Checker** | Read calendar year; print `Leap Year` or `Not a Leap Year`. | $2,000\text{ ms}$ / $256\text{ MiB}$ | `2024` $\to$ `Leap Year` | `1900` $\to$ `Not a Leap Year` | `2000` $\to$ `Leap Year` |

### Multi-Language Solution Compatibility
All 10 benchmark problems are tested and verified with standard solutions across all four supported languages:
- **Python 3.13:** e.g. `a, b = map(int, input().split()); print(a + b)`
- **C11 (`gcc`):** e.g. `scanf("%d %d", &a, &b); printf("%d\n", a + b);`
- **C++17 (`g++`):** e.g. `cin >> a >> b; cout << a + b << "\n";`
- **Java 21 (`OpenJDK`):** e.g. `Scanner sc = new Scanner(System.in); int a = sc.nextInt(), b = sc.nextInt(); System.out.println(a + b);`

All runner templates feature normalized newline stripping (`strip()`), preventing whitespace mismatches from causing false `Wrong Answer` verdicts.


