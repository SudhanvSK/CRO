# Business Rules & Invariants Reference

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  

---

## 1. Resource Allocation & Capacity Rules (E3)

### BR-01: 10% Host Safety Reserve Rule
* **Formula:** $\text{Allocatable Capacity} = \text{Total} - \text{Reserved}$
* **Constraint:** For every resource pool (CPU, RAM, and each GPU):
  $$\text{Reserved} \ge \lceil 0.10 \times \text{Total} \rceil$$
  $$\text{Allocated} + \text{Requested} \le \text{Total} - \text{Reserved}$$
* **Enforcement:** Enforced in the atomic allocation transaction within E3 and protected at the database level by a `CHECK` constraint: `CHECK (allocated >= 0 AND allocated <= total - reserved)`.
* **Rationale:** Preserves host operating system stability, daemons, PostgreSQL server, and supervisor execution buffers under peak workload saturation.

### BR-02: Unified Resource Model & Integer Units
* **Resource Dimension Units:**
  * **CPU:** Millicores ($1\text{ vCPU} = 1000\text{ millicores}$).
  * **RAM:** Megabytes ($1\text{ GB} = 1024\text{ MiB}$).
  * **VRAM:** Megabytes ($1\text{ GB} = 1024\text{ MiB}$).
* **Rule:** All resource accounting is performed using non-negative integers. No floating-point numbers or fractional decimal representations are permitted in allocation math.
* **Rationale:** Eliminates floating-point rounding errors and ensures exact audit reconciliation.

### BR-03: Single-GPU Non-Splitting Rule
* **Rule:** A job requesting GPU memory ($VRAM > 0$) must be allocated on a single GPU that satisfies the request:
  $$\text{Requested VRAM} \le \text{GPU.total} - \text{GPU.reserved} - \text{GPU.allocated}$$
* **Constraint:** VRAM from multiple GPUs cannot be aggregated, combined, or partitioned across physical devices for a single job.
* **Placement Algorithm:** Best-Fit. Among GPUs with sufficient unreserved free VRAM, select the GPU with the smallest free headroom that satisfies the request.

### BR-04: Globally Consistent Lock Ordering Rule
* **Rule:** Any transaction modifying or inspecting resource capacity must acquire row-level locks (`SELECT ... FOR UPDATE`) in **strictly ascending `resource_id` order**:
  $$\text{Lock Order: } \text{resource\_id}_1 < \text{resource\_id}_2 < \dots < \text{resource\_id}_k$$
* **Rationale:** Mathematically eliminates circular wait conditions, guaranteeing zero database deadlocks during high-concurrency allocations.

### BR-05: Single Open Allocation Invariant
* **Rule:** A job may hold at most one open allocation record at any given time.
* **Enforcement:** Enforced via PostgreSQL partial unique index:
  ```sql
  CREATE UNIQUE INDEX idx_allocations_open_job ON allocations (job_id) WHERE status = 'open';
  ```

### BR-06: Idempotent Resource Release Rule
* **Rule:** Repeated release calls for the same `job_id` must be idempotent. If an allocation is already marked `released`, E3 returns `ALREADY_RELEASED` immediately without modifying capacity totals or audit tables.
* **Rationale:** Prevents double-decrement bugs during simultaneous timeout, cancellation, or recovery sweeps.

### BR-07: Resource Reconciliation Invariant
* **Rule:** At all times, the `allocated` counter on each resource row must exactly equal the sum of active allocation items:
  $$\forall r \in \text{resources}, \quad r.\text{allocated} = \sum_{a \in \text{open allocations}} a.\text{items}[r].\text{amount}$$
* **Audit Rule:** Every transition (allocate, refuse, release) must record an immutable audit row in `allocation_audit` within the same database transaction.

---

## 2. Workload Scheduling & Queue Rules (E2)

### BR-08: Need Class Derivation Matrix
* **Rule:** `need_class` is an integer where **smaller values indicate higher priority**.
* **Assignment Policy:** Priority is derived strictly from the workload context and active lab session, **never** from user seniority or designation.

| Workload Type | Lab Session Status | Derived Need Class | Priority Rank | Description |
| :--- | :--- | :---: | :---: | :--- |
| `code_eval` | Active Exam Session (`kind='exam'`, active window) | **1** | Highest | Lab examination submission; zero delay permitted. |
| `code_eval` | Active Lab Session (`kind='lab'`, active window) | **2** | High | Regular lab practical submission. |
| `code_eval` | No active session (Self-study / Practice) | **2** | High | Standard code evaluation. |
| `cpu_intensive` | Any / Standalone | **3** | Normal | CPU compute workload (simulations, data processing). |
| `memory_intensive` | Any / Standalone | **3** | Normal | Large RAM analytical workload. |
| `gpu_intensive` | Any / Standalone | **3** | Normal | GPU accelerated matrix / deep learning workload. |
| `mixed` | Any / Standalone | **3** | Normal | Heterogeneous compute workload. |

* **Immutability:** Once assigned at job creation, `need_class` remains fixed for the lifetime of the job, even if the lab session closes while the job is waiting in the queue.

### BR-09: Scheduling Policies & Candidate Selection
* **Active Policy 1: First-Come, First-Served (FCFS)**
  * Inspects the head of the FIFO queue (`submitted_at ASC, job_id ASC`).
  * If the head fits the current capacity snapshot, it is submitted to E3 for admission.
  * If the head does not fit, it **remains at the head**. No subsequent job may bypass the head (Strict Head-of-Line Blocking).
* **Active Policy 2: Priority by Need**
  * Maintains candidate jobs in a Binary Min-Heap ordered by:
    $$\text{Key} = (\text{need\_class}, \text{submitted\_at}, \text{job\_id})$$
  * Evaluates candidates in priority order. Selects the **first candidate that fits** the available capacity snapshot.

### BR-10: 60-Second Anti-Starvation Guard
* **Rule:** If the oldest waiting job in the queue has a waiting time:
  $$\text{now}() - \text{job.submitted\_at} \ge 60\text{ seconds}$$
  then Priority-by-Need candidate selection is temporarily bypassed for that admission cycle.
* **Mechanism:** The starving job becomes the **sole candidate** evaluated in that cycle:
  * If it fits current free capacity, it is submitted to E3.
  * If it does not fit, **no other job is admitted** during that cycle.
* **Rationale:** Prevents large, low-priority workloads from being perpetually starved by streams of small, high-priority jobs.

### BR-11: Admission Cycle Ticking & Pausing
* **Periodic Trigger:** Admission cycle executes every $0.5\text{ seconds}$.
* **Event-Driven Trigger:** Admission cycle triggers immediately upon receiving a `capacity_changed` broadcast from E3 following a resource release.
* **Pause Guard:** If admission is paused by E4 (`admission_paused = true`), the admission cycle immediately exits without evaluating candidates.

---

## 3. Worker Execution & Process Control Rules (E1)

### BR-12: Process-Before-Release Termination Invariant
* **Rule:** Resources held by a running job must **never** be released until E1 has verified that all processes belonging to that job's container/sandbox have completely terminated.
* **Confirmation Mechanism:** E1 issues `SIGTERM`, waits $2.0\text{ seconds}$, issues `SIGKILL`, checks `/proc` or container cgroup pids to verify `count == 0`, and returns `stopped, confirmed` to the caller.

### BR-13: Sandbox Security Constraints
* Every job runs in an isolated container/cgroup v2 with:
  * Unprivileged UID/GID (10001:10001).
  * `--security-opt=no-new-privileges`.
  * All Linux capabilities dropped (`--cap-drop=ALL`).
  * Root filesystem mounted strictly read-only (`--read-only`).
  * Network disabled completely (`--network=none`).
  * `pids.max = 64` to prevent process spawning / fork bombs.
  * Swap disabled (`memory.swap.max = 0`).

### BR-14: Code Evaluation Verdict Logic
* Expected test case outputs must never be copied into or made accessible from within the sandbox.
* Output comparison occurs in the trusted evaluation harness outside the sandbox.
* **Verdicts:**
  * **Accepted (AC):** Exit code 0, wall-clock time $\le \text{limit}$, output matches expected exactly.
  * **Wrong Answer (WA):** Exit code 0, output differs from expected.
  * **Compilation Error (CE):** Compiler exits non-zero; compilation log captured.
  * **Time Limit Exceeded (TLE):** Wall-clock duration exceeds declared `time_limit_s`.
  * **Memory Limit Exceeded (MLE):** Kernel/cgroup OOM event or container killed with OOM status. (Exit code 137 alone is insufficient; OOM evidence required).
  * **Runtime Error (RE):** Process exits with non-zero exit code or uncaught signal (SIGSEGV, SIGFPE).

---

## 4. Monitoring, Heartbeats & Recovery Rules (E4)

### BR-15: Heartbeat & Worker Loss Protocol
* **Supervisor Heartbeat:** Trusted worker supervisor emits heartbeat to E4 every $2.0\text{ seconds}$.
* **Sweep Interval:** E4 runs a liveness check every $1.0\text{ second}$.
* **Worker Loss Condition:** A worker is declared `lost` if:
  $$\text{now}() - \text{last\_heartbeat\_at} > 6.0\text{ seconds} \quad (\ge 3\text{ consecutive missed heartbeats})$$
* **Late Heartbeat Policy:** If a heartbeat arrives for a worker that has already been declared lost, it is discarded immediately.

### BR-16: Recovery Protocol & Maximum Requeue Limit
* When a worker is declared lost, E4 executes the sequential recovery workflow:
  1. Requests E1 to stop and terminate all worker processes (`stop(job_id)`).
  2. Awaits confirmation from E1 (`stopped, confirmed`).
  3. Requests E3 to release resources (`release(job_id)`).
  4. If `job.retry_count < 2`:
     * Increments `retry_count = retry_count + 1`.
     * Requeues job via E2, **strictly preserving original `submitted_at` timestamp**.
     * Job state transitions: `running` $\rightarrow$ `failed: worker lost` $\rightarrow$ `released` $\rightarrow$ `queued`.
  5. If `job.retry_count >= 2`:
     * Marks job permanently `failed`.
     * Job state transitions: `running` $\rightarrow$ `failed: worker lost` $\rightarrow$ `released`.
* **Platform Boot Reconciliation:** When the server restarts, all jobs in states `admitted`, `allocated`, or `running` with no active supervisor are treated as lost workers and recovered via this protocol.

### BR-17: Role-Based Access Control (RBAC) Permissions

| Action / Capability | Student | Faculty | Administrator |
| :--- | :---: | :---: | :---: |
| Submit workload request | Yes | Yes | Yes |
| View own jobs, status, logs & verdicts | Yes | Yes | Yes |
| View other users' jobs & source code | **No** (403) | Yes (Course/Lab) | Yes |
| Cancel own queued or running job | Yes | Yes | Yes |
| Cancel other users' jobs | **No** (403) | **No** (403) | Yes |
| Manage Lab Sessions (Create, Open, Close) | **No** (403) | Yes | Yes |
| Manage Problems & Reference Test Cases | **No** (403) | Yes | Yes |
| View System Resource Dashboard & Utilization | Yes (Read) | Yes (Read) | Yes (Read) |
| Change Active Scheduling Policy (FCFS / Need) | **No** (403) | **No** (403) | Yes |
| Pause / Resume Workload Admissions | **No** (403) | **No** (403) | Yes |
| Modify Resource Capacity Profiles | **No** (403) | **No** (403) | Yes |
