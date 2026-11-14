# Requirements Traceability Matrix (RTM) & Verification Baseline

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  

---

## 1. Functional Requirements (FR) Traceability

| FR ID | Priority | Description | Owning Engine | S0 Objective / Need | Design Component (S2/S3) | DB Entities Involved | Verification & Test Reference |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **FR-01** | Mandatory | Support FCFS scheduling as baseline and need-based priority scheduling as alternative policy. | E2 | Obj 1, 2 (Queue & Scheduling) | Policy Selector, FIFO List, Min-Heap | `jobs`, `workload_types` | Test FCFS arrival ordering; test priority by need with tie-breaking; verify 60s starvation guard. (Suite B1, B2) |
| **FR-02** | Mandatory | Accept workload requests (resource vector, duration, priority, type, payload), reject invalid requests with field errors, assign unique Job ID, queue job. | E2 | Obj 1, 2 (Workload Intake) | Request Validator, Job Registry | `jobs`, `workload_types`, `lab_sessions` | Validation Batch V1 (1,000 requests); test field-specific validation errors; check unique Job ID generation. |
| **FR-03** | Mandatory | Check whether requested resources fit allocatable capacity. If insufficient, keep queued and recheck in next cycle or on capacity change. | E2 | Obj 1, 2 (Admission Control) | Fit Checker, Admission Cycle | `jobs`, `resources` (snapshot) | Submit job exceeding free capacity; verify it remains queued with zero allocation; verify recheck upon release. |
| **FR-04** | Challenge | Suspend new job admissions while host or execution backend is unhealthy, resume once healthy; running jobs continue unaffected. | E4 | Obj 5 (Host Monitoring) | Host-Health Guard | `worker_liveness`, system telemetry | Simulate host memory exhaustion / high load; confirm admission paused; verify running jobs continue; verify auto-resume. |
| **FR-05** | Mandatory | Allocate all requested resources atomically using row-level locking (`SELECT ... FOR UPDATE` in ascending `resource_id` order), prevent partial allocation, verify 10% reserve. | E3 | Obj 3 (Safe Allocation) | Allocation Transaction Manager, GPU Placement | `resources`, `allocations`, `allocation_items` | Concurrency Test: 2 jobs compete for last CPU/GPU unit; exactly 1 succeeds; forced failure rollback leaves zero partial state. |
| **FR-06** | Mandatory | Write an append-only audit record for every resource allocation, refusal, and release event. | E3 | Obj 3 (Auditing) | Audit Writer | `allocation_audit` | Concurrency & lifecycle tests: verify 100% correlation between allocation events and audit rows. |
| **FR-07** | Mandatory | Dispatch an admitted and allocated job to an available isolated worker for execution. | E1 | Obj 4 (Execution Control) | Dispatcher, Worker Supervisor | `attempts` | Dispatch benchmark jobs; confirm worker process spawn within 2 seconds of committed allocation. |
| **FR-08** | Mandatory | Execute each job in its own worker process under allocated CPU and memory limits and declared time limit; stop overrunning jobs; confirm termination before release. | E1 | Obj 4 (OS Limits) | Sandbox Launcher (cgroups v2), Time-Limit Timer | `attempts` | Run CPU/memory stress test; trigger memory limit (OOM) and wall-clock timeout; verify process termination confirmation. |
| **FR-09** | Mandatory | Compile code submissions, execute against defined test cases inside sandbox, compare outputs outside sandbox, store per-case and overall verdicts. | E1 | Obj 4 (Code Evaluation) | Code-Evaluation Runner, Output Comparator | `problems`, `test_cases`, `test_results`, `attempts` | Reference Set R1 (20 benchmark programs: correct, wrong answer, compile error, runtime error, TLE, MLE). Verdict accuracy $\ge 99\%$. |
| **FR-10** | Challenge | Allow students/faculty to cancel own jobs and admins to cancel any job. Reject unauthorized cancellation; remove queued jobs; stop running jobs before release. | E1 (+ E4, E3) | Obj 4 (Cancellation) | Auth & Role Guard, Stop and Confirm Manager | `jobs`, `attempts`, `allocations` | Test student cancelling own vs other's job; cancel queued job (verify queue removal); cancel running job (verify process kill + release). |
| **FR-11** | Mandatory | Record every job-state transition in append-only history; update dashboard and live feed over WebSocket within 2s, filtered by role. | E4 | Obj 5 (State Tracking) | State Tracker, DB Trigger, Dashboard Publisher | `job_state_history`, `jobs` | Transition jobs across all states; time-stamp commit to WebSocket push; verify role filtering (student sees only own jobs). |
| **FR-12** | Mandatory | Receive worker heartbeats every 2s; declare worker lost when no heartbeat is received for 6s (3 missed beats). Ignore late beats. | E4 | Obj 5, 6 (Failure Detection) | Heartbeat Monitor | `worker_liveness`, `attempts` | Kill worker process mid-execution; verify failure detected between 6.0s and 7.0s; verify late heartbeats are discarded. (Suite F1) |
| **FR-13** | Mandatory | Release all resources held by a job in one atomic transaction upon terminal state, after process termination is confirmed; record release in audit log. | E3 | Obj 3 (Resource Release) | Release Transaction Manager | `resources`, `allocations`, `allocation_items`, `allocation_audit` | Terminal state trigger: verify capacity returned to `resources`, allocation marked released, audit record logged, idempotency on repeated call. |
| **FR-14** | Mandatory | On worker failure, stop leftover processes, release resources, requeue job (max 2 retries, preserving arrival time); reconcile lost jobs on platform boot. | E4 (+ E1, E2, E3) | Obj 6 (Recovery) | Recovery Coordinator, Job Reconciler | `attempts`, `jobs`, `allocations` | Simulate worker crash; verify stop $\rightarrow$ release $\rightarrow$ requeue cycle; verify retry counter increments; verify final failed state on 3rd failure. (Suite F1, F2) |
| **FR-15** | Mandatory | Authenticate users, maintain role-based sessions (token hash), enforce permissions (Student, Faculty, Admin), prevent unauthorized job access. | E4 | Obj 5 (Security & RBAC) | Auth & Role Guard, Session Manager | `users`, `login_sessions` | Test login with valid/invalid credentials; verify session expiry; verify role boundary violations return 401/403. |

---

## 2. Non-Functional Requirements (NFR) Traceability

| NFR ID | Category | Target Metric | Measurement Context & Baseline | Owning Engine | Supporting Engines | Verification Method |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **NFR-01** | Performance | Scheduling wait $\le 2\text{ s}$; Job start $\le 5\text{ s}$ from submission | Measured from job eligibility to dispatch decision; job start from submission to worker start when resources are available. | E2 | E1, E3 | Benchmark suite B1: submit valid batch under sufficient capacity; calculate 95th percentile scheduling wait and start latency. |
| **NFR-02** | Throughput | $\ge 50\text{ completed jobs/min}$ | Sustained completion rate under standard benchmark workload mix on reference host (32 vCPU, 128 GB RAM). | E1 | E2, E3, E4 | Benchmark suite B1: sustained execution of 500 heterogeneous jobs; record jobs completed per minute. |
| **NFR-03** | Correctness | Validation accuracy $\ge 99\%$; Verdict accuracy $\ge 99\%$ | 1,000 synthetic malformed/valid requests; 20 reference code programs with known outcomes across multiple languages. | E2 (Validation) / E1 (Verdict) | - | Batch V1 (1,000 requests with missing/out-of-range fields); Reference Set R1 (20 programs covering AC, WA, CE, RE, TLE, MLE). |
| **NFR-04** | Efficiency | Under saturation: CPU $\ge 70\%$, RAM $\ge 60\%$, GPU/VRAM $\ge 60\%$ | Average resource utilization of allocatable capacity during active benchmark saturation window. | E2 | E3 | Saturation benchmark B2: high-concurrency job submission; sample utilization every 1 second; average across active window. |
| **NFR-05** | Consistency | 0 duplicate, missing, or inconsistent records; Job state tracking accuracy $\ge 99\%$ | Audit log reconciliation against allocation items; comparison of recorded state vs actual process/worker state. | E3 | E4 | Invariant reconciliation script: `allocated == SUM(allocation_items)` for all open allocations; state history completeness check. |
| **NFR-06** | Safety & Capacity | 0 over-allocation events; $\le 90\%$ capacity allocated ($\ge 10\%$ host safety reserve) | Verified continuously under heavy concurrent allocation stress; check constraints as backstop. | E3 | - | Concurrency stress test: 100 simultaneous allocation requests competing for remaining resources; assert total allocated never exceeds 90%. |
| **NFR-07** | Performance | Resource release $\le 2\text{ s}$; 0 resource leaks after cleanup | Time from terminal event / stop confirmation to DB commit; verify zero lingering allocations post-cleanup. | E3 | E1 | Measure elapsed time from worker exit / stop signal to release transaction commit; verify total allocated returns to baseline. |
| **NFR-08** | Reliability | Worker loss detection $\le 6\text{ s}$; Recovery & requeue $\le 10\text{ s}$ total | Measured from last heartbeat to worker mark lost (6s), stop confirmation, resource release, and requeue placement. | E4 | E1, E2, E3 | Failure test F1: forcefully kill worker process with SIGKILL; assert detection at 6s; assert requeue committed before 10s. |
| **NFR-09** | Observability | Dashboard update latency $\le 2\text{ s}$ | Measured from DB state transition commit to receipt of WebSocket event by client. | E4 | - | WebSocket latency benchmark: time-stamp commit event and receive timestamp on connected test client. |
| **NFR-10** | Correctness | Timeout enforcement $\ge 99\%$ | Percentage of jobs exceeding declared `time_limit_s` terminated via SIGTERM/SIGKILL and classified as `failed: timeout`. | E1 | - | Timeout test suite: 100 jobs running infinite loops or sleeps exceeding declared limit; assert 100% terminated and classified correctly. |

---

## 3. Use Case to Requirement Mapping

| Use Case ID | Use Case Name | Primary Actor | Covered FRs | Covered NFRs |
| :--- | :--- | :--- | :--- | :--- |
| **UC-01** | Submit a Workload Request | Student, Faculty, Automated Script | FR-02, FR-11, FR-15 | NFR-01, NFR-03 |
| **UC-02** | Admit the Next Eligible Workload | Scheduling Cycle (Timer / Capacity Event) | FR-01, FR-03, FR-04 | NFR-01, NFR-04 |
| **UC-03** | Allocate Resources to an Admitted Job | E2 (on behalf of job) | FR-05, FR-06 | NFR-05, NFR-06 |
| **UC-04** | Release the Resources of a Finished Job | E1 (terminal event) / E4 (worker lost) | FR-06, FR-13, FR-14 | NFR-05, NFR-07 |
| **UC-05** | Execute a Workload Under Limits | Worker Process / Dispatcher | FR-07, FR-08, FR-12 | NFR-01, NFR-02, NFR-10 |
| **UC-06** | Evaluate a Code Submission | Worker Process / Evaluator | FR-08, FR-09 | NFR-03 |
| **UC-07** | Cancel a Job | Student, Faculty (own), Admin (any) | FR-10, FR-13, FR-15 | NFR-07 |
| **UC-08** | Monitor Jobs & Resources | Student, Faculty, Admin | FR-11, FR-15 | NFR-05, NFR-09 |
| **UC-09** | Detect a Worker Failure & Recover | Heartbeat Timeout Timer / E4 | FR-12, FR-13, FR-14 | NFR-08 |
| **UC-10** | Log In & Establish Role Session | Student, Faculty, Admin | FR-15 | NFR-09 |
