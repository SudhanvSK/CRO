# Architecture Baseline & System Decomposition

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Document Reference:** Chapter 4 Sprint 1 Handbook & Architectural Annex A  
**Diagrams:** [Architecture Diagrams Directory](file:///d:/computing-resource-orchestrator/docs/diagrams)

---

## 1. High-Level Architectural Paradigm

The system is constructed as a **Single-Host Modular Application** operating across three distinct layers. Per approved review decisions (Annex A), the system explicitly rejects multi-service / microservice distribution on a single node to eliminate unnecessary network latency, serialization overhead, distributed failure modes, and two-phase commit overhead.

![Overall System Architecture](file:///d:/computing-resource-orchestrator/docs/diagrams/overall_system_architecture.png)

```
+-----------------------------------------------------------------------------------+
|                                    UPPER LAYER                                    |
|                      Presentation: Web Browser UI & Automated Scripts            |
|  [Login]   [Submit Job]   [My Jobs & Results]   [Live Monitor]   [Admin Console]  |
+------------------------------------------+----------------------------------------+
                                           | REST over HTTPS (JSON)
                                           | WebSockets (Live Push)
+------------------------------------------v----------------------------------------+
|                                   MIDDLE LAYER                                    |
|            Application Logic: Modular Single-Host Server (FastAPI / Python)       |
|                                                                                   |
|  +--------------------+  +--------------------+  +-----------------------------+  |
|  | E4: Job Monitoring |  | E2: Workload       |  | E3: Transaction-Safe        |  |
|  |     & Recovery     |  |     Scheduling     |  |     Resource Allocation     |  |
|  | - API Gateway      |  | - Request Validator|  | - Capacity Snapshot         |  |
|  | - Auth & RBAC      |  | - Queue (FIFO/Heap)|  | - Atomic Allocation Tx      |  |
|  | - State Tracker    |  | - FCFS / Priority  |  | - Atomic Release Tx         |  |
|  | - Heartbeat Monitor|  | - 60s Starv. Guard |  | - Row-Level Locking         |  |
|  | - Recovery Coord.  |  | - Admission Cycle  |  | - 10% Host Reserve          |  |
|  | - Live Push (WS)   |  |                    |  | - Audit Writer              |  |
|  +---------+----------+  +---------+----------+  +--------------+--------------+  |
|            |                       |                            |                 |
|            +-----------------------+----------------------------+                 |
|                                    |                                              |
|                      +-------------v--------------+                               |
|                      | E1: Process Execution      |                               |
|                      |     & Control Engine       |                               |
|                      | - Worker Dispatcher        |                               |
|                      | - Sandbox Launcher         |                               |
|                      | - Supervisor & Heartbeats  |                               |
|                      | - Code Evaluator           |                               |
|                      | - Time-Limit Timer         |                               |
|                      +----------------------------+                               |
+------------------------------------------+----------------------------------------+
                                           | Database Transactions / Process Control
+------------------------------------------v----------------------------------------+
|                                 BACK-END LAYER                                    |
|                   Data Persistence & Host Execution Infrastructure                |
|                                                                                   |
|  +--------------------------------+ +------------------+ +---------------------+  |
|  | PostgreSQL Relational Database | |  Job File Store  | | Shared Host Server  |  |
|  | (15 Tables in BCNF, ACID, locks| |  (Source code,   | | (32 vCPUs, 128 GB,  |  |
|  |  isolated table ownership)     | |   test cases,    | |  2x 16 GB GPUs,     |  |
|  |                                | |   outputs, logs) | |  cgroups v2 sandbox)|  |
|  +--------------------------------+ +------------------+ +---------------------+  |
+-----------------------------------------------------------------------------------+
```

---

## 2. Engine Interaction & Dependency Topology

Communication between engines occurs via strongly typed in-process interfaces, while maintaining strict isolation of database table ownership. Every state mutation is executed inside a transaction.

![Engine Interaction Diagram](file:///d:/computing-resource-orchestrator/docs/diagrams/engine_interaction.png)

### The 12 Formal Inter-Engine Message Contracts:
1. **User $\rightarrow$ E4 (`REST/HTTPS`):** Authentication credentials, job submissions, job cancellation, query filters, dashboard metrics requests.
2. **E4 $\rightarrow$ E2 (`Function Call`):** `submit(user_id, role, resource_vector, time_limit_s, workload_type, lab_session_id, problem_id, file_ref)` — forwards validated, authenticated workload request.
3. **E3 $\rightarrow$ E2 (`Function Call`):** `snapshot()` — returns non-blocking advisory snapshot of free allocatable capacity (CPU, RAM, per-GPU VRAM).
4. **E2 $\rightarrow$ E3 (`Function Call`):** `allocate(job_id, resource_vector)` — requests atomic, row-locked resource commitment for an admitted candidate.
5. **E3 $\rightarrow$ E1 (`Function Call`):** `dispatch(job_id, allocation_id, limits, gpu_device, file_ref)` — dispatches allocated workload to execution worker. (If refused by E3, job stays in E2 queue).
6. **E1 $\rightarrow$ E4 (`In-Process Event / Function Call`):** `heartbeat(attempt_id, timestamp)` every 2s; `state_event(job_id, state, reason, verdict, exit_code)`.
7. **E1 $\rightarrow$ E3 (`Function Call`):** `release(job_id)` — signals normal or abnormal workload termination to initiate resource release.
8. **E3 $\rightarrow$ E2 (`In-Process Event`):** `capacity_changed` — broadcast upon release commit to trigger an immediate out-of-band E2 admission cycle.
9. **E4 $\rightarrow$ E1 (`Function Call`):** `stop(job_id)` — triggers termination when worker is declared lost or user cancels job; E1 responds with `stopped, confirmed`.
10. **E4 $\rightarrow$ E3 (`Function Call`):** `release(job_id)` — initiates resource release *only after* E1 confirms process termination during failure recovery or cancellation.
11. **E4 $\rightarrow$ E2 (`Function Call`):** `requeue(job_id)` — re-inserts recovered job into queue (preserving initial `submitted_at`, incrementing `retry_count`, max 2 retries); `cancel_queued(job_id)`; `pause_admission()` / `resume_admission()`.
12. **E4 $\rightarrow$ User (`WebSocket /ws/events`):** Pushes real-time job state transitions, queue changes, and capacity telemetry to connected dashboards within 2 seconds.

---

## 3. Detailed Engine Decomposition

### 3.1 E1: Process Execution & Control Engine
* **Owner:** Abhishek Kuri (01FE24BCS120)
* **Primary Responsibility:** Dispatches admitted jobs to worker processes, enforces OS-level CPU, memory, and time limits, stops running jobs upon overrun, cancellation, or failure, verifies process termination, and executes the compile-run-verdict pipeline for code evaluation.
* **Component Breakdown:**
  * **Dispatcher:** Receives allocated job from E3; initializes execution attempt in DB; triggers worker spawn within 2s.
  * **Sandbox Launcher:** Configures container / cgroup v2 sandbox with `cpu.max`, `memory.max` (swap disabled), `pids.max = 64`, no network access (`--net=none`), read-only root filesystem, drop Linux capabilities. Assigns specific GPU device if VRAM was allocated.
  * **Worker Supervisor:** Supervises the child worker process; collects standard output and standard error; emits heartbeats to E4 every 2s; intercepts exit codes.
  * **Code-Evaluation Runner:** Compiles code inside sandbox; iterates through test cases; runs each test case under problem CPU/memory/time bounds; compares generated output against reference output *outside* the sandbox; records per-case and overall verdict.
  * **Stop and Confirm Manager:** Issues `SIGTERM` followed by `SIGKILL` (after 2s grace); inspects process tree to verify zero leftover processes; returns unambiguous confirmation before resource release.
  * **Time-Limit Timer:** Monitors wall-clock execution against `time_limit_s`; triggers termination on timeout.
* **Data Entities Owned:** `attempts`, `problems`, `test_cases`, `test_results`.

![E1 Architecture](file:///d:/computing-resource-orchestrator/docs/diagrams/e1_architecture.png)

---

### 3.2 E2: Workload Scheduling Engine
* **Owner:** Sudhanv Kulkarni (01FE24BCS114)
* **Primary Responsibility:** Validates workload requests, assigns unique Job IDs, maintains the pending queue, computes need classes, enforces FCFS and Priority-by-Need scheduling policies with a 60-second starvation guard, executes preliminary capacity fit checks, and manages requeued jobs.
* **Component Breakdown:**
  * **Request Validator:** Validates presence and bounds of all fields; derives `need_class` based on workload type and active lab session.
  * **Job Registry:** Generates unique sequential `job_id`; writes initial job row in state `queued`.
  * **Queue Manager:** Dual-index queue structure:
    * *FIFO List:* Doubly linked list preserving strict arrival order (`submitted_at`).
    * *Binary Min-Heap:* Priority queue keyed on tuple `(need_class, submitted_at, job_id)`.
    * *Hash Map:* Fast $O(1)$ indexing by `job_id` for removals, cancellations, and status checks.
  * **Policy Selector:**
    * *FCFS:* Examines head of FIFO list. If it fits, submits to E3; if not, head waits (strict head-of-line blocking).
    * *Priority by Need:* Examines candidates in min-heap order; selects first candidate that fits available capacity.
  * **Starvation Guard:** If the oldest waiting job in the queue has waited $\ge 60\text{ seconds}$, it becomes the *sole candidate* for the admission cycle. If it does not fit, no job is admitted in that cycle.
  * **Fit Checker:** Checks candidate vector against non-blocking capacity snapshot from E3.
  * **Admission Cycle:** Ticks periodically every 0.5s and wakes immediately upon receiving `capacity_changed` from E3. Suspends execution when admission is paused by E4.
* **Data Entities Owned:** `jobs`, `workload_types`, `lab_sessions`.

![E2 Architecture](file:///d:/computing-resource-orchestrator/docs/diagrams/e2_architecture.png)

---

### 3.3 E3: Transaction-Safe Resource Allocation Engine
* **Owner:** Sagar Narasannavar (01FE24BCS005)
* **Primary Responsibility:** Authoritative owner of compute resource capacity; maintains capacity table with a strict 10% host safety reserve; executes atomic row-locked allocation and release transactions; performs GPU placement; writes append-only allocation audit records; guarantees zero over-allocation.
* **Component Breakdown:**
  * **Snapshot Reader:** Returns advisory unallocated capacity (`total - reserved - allocated`) without taking row locks.
  * **Allocation Transaction Manager:** Initiates ACID transaction; locks required resource rows using `SELECT ... FOR UPDATE` in strict ascending `resource_id` order (eliminating deadlocks); rechecks available capacity against $90\%$ allocatable ceiling; updates `allocated`; creates `allocations` and `allocation_items` records; logs audit row; commits. If capacity check fails, rolls back completely and writes refusal audit row.
  * **GPU Placement:** Evaluates individual GPU rows; performs best-fit selection (smallest free VRAM that satisfies requested amount) on a single GPU. Never fragments or splits VRAM across GPUs.
  * **Release Transaction Manager:** Initiates ACID transaction; locates open allocation for `job_id`; locks allocation row; if already released, exits idempotently (`ALREADY_RELEASED`); locks resource rows in ascending `resource_id` order; decrements `allocated`; marks allocation `released`; logs audit row; commits.
  * **Capacity-Changed Broadcaster:** Emits notification to E2 after every successful release transaction.
  * **Invariant Checker:** Verifies reconciliation invariant: `resources.allocated == SUM(allocation_items.amount)` for all open allocations.
* **Data Entities Owned:** `resources`, `allocations`, `allocation_items`, `allocation_audit`.

![E3 Architecture](file:///d:/computing-resource-orchestrator/docs/diagrams/e3_architecture.png)

---

### 3.4 E4: Job Monitoring & Recovery Engine
* **Owner:** Aniruddh Naik (01FE24BCS034)
* **Primary Responsibility:** Authenticates users and enforces role-based access control; tracks and records all job-state transitions in an append-only history; receives worker heartbeats; detects worker crashes; coordinates multi-step recovery; monitors host health to pause/resume admissions; pushes real-time updates to dashboards.
* **Component Breakdown:**
  * **Auth & Role Guard:** Validates user credentials; stores bcrypt salted hashes; manages sessions via cryptographically secure session tokens; enforces RBAC permissions (Student, Faculty, Admin).
  * **API Gateway:** Exposes REST routes; deserializes JSON payloads; routes requests to E2, E3, or E1.
  * **State Tracker:** Enforces valid state transitions defined by the finite-state machine; writes every transition to append-only `job_state_history` with actor, timestamp, and reason.
  * **Heartbeat Monitor:** Receives supervisor heartbeats every 2s; executes sweep every 1s; marks worker as lost if no heartbeat is received for $> 6\text{ seconds}$ (3 missed beats). Discards late heartbeats once worker is marked lost.
  * **Recovery Coordinator:** Executes the 4-step recovery protocol:
    1. Directs E1 to stop worker processes.
    2. Awaits confirmation from E1 that all processes have terminated.
    3. Requests E3 to release allocated resources.
    4. If job `retry_count < 2`, instructs E2 to requeue job with original `submitted_at`; otherwise marks job permanently `failed`.
  * **Host-Health Guard:** Monitors host memory availability and execution backend responsiveness; triggers `pause_admission()` if host resources are critically depleted; triggers `resume_admission()` upon stabilization.
  * **Dashboard Publisher:** Broadcasts real-time events over WebSocket (`/ws/events`) to authenticated UI clients within 2 seconds.
* **Data Entities Owned:** `users`, `login_sessions`, `job_state_history`, `worker_liveness`.

![E4 Architecture](file:///d:/computing-resource-orchestrator/docs/diagrams/e4_architecture.png)

---

## 4. Storage & Execution Architecture

1. **PostgreSQL Relational Storage:**
   * Single shared database containing 15 tables strictly segregated by engine ownership.
   * Row-level locking (`FOR UPDATE`) with ascending key order.
   * Append-only history and audit tables (`job_state_history`, `allocation_audit`).
2. **Job File Store (`storage/`):**
   * Stored on the local host filesystem, referenced in the database by relative path.
   * `storage/problems/<problem_id>/`: Contains problem description, compilation parameters, and hidden test cases (`input_1.txt`, `expected_1.txt`).
   * `storage/jobs/<job_id>/`: Contains submitted source code / script payload.
   * `storage/logs/<job_id>/<attempt_no>/`: Contains captured `stdout.log`, `stderr.log`, and compilation logs.
   * Mounted **read-only** into the sandbox container; container writes output only to an ephemeral mounted workspace directory.
3. **Execution Host & Sandbox Isolation:**
   * Linux cgroups v2 hierarchy: `/sys/fs/cgroup/cro_jobs/job_<job_id>/`
   * Memory limit: `memory.max = <ram_mib>M`, `memory.swap.max = 0` (swap disabled to ensure strict memory capping).
   * CPU quota: `cpu.max = "<cpu_milli * 100> 100000"` (e.g., 1000 millicores = 100ms quota per 100ms period).
   * Process limit: `pids.max = 64` (prevents fork bombs).
   * Network isolation: Container launched with `--network none` (zero outbound/inbound network).
   * User privileges: Dedicated unprivileged user (UID/GID 10001); drop all Linux capabilities (`--cap-drop=ALL`); `--security-opt=no-new-privileges`.
