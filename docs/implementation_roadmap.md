# Implementation Roadmap & Phase-Wise Execution Plan

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  
**Target Platform:** Ubuntu 24.04 LTS / Cross-Platform Development  

---

## Phase Overview & Dependency Hierarchy

```
[Phase 0: Document Analysis & Project Baseline]  <== WE ARE HERE
                         |
[Phase 1: Project Foundation & Environment Setup]
                         |
[Phase 2: Database Schema & Engine 3 (Resource Allocation)]
                         |
[Phase 3: Engine 4 Foundation (Auth, State Model, Heartbeats)]
                         |
[Phase 4: Engine 2 (Workload Scheduling & Queues)]
                         |
[Phase 5: Engine 1 (Process Execution & Sandbox Controls)]
                         |
[Phase 6: Full Engine Integration & Failure Recovery]
                         |
[Phase 7: Frontend Web Application (Glassmorphism & Live Telemetry)]
                         |
[Phase 8: Final Validation, Benchmark Suites & Deliverables]
```

---

## Detailed Phase Breakdown

### Phase 0: Document Analysis & Project Baseline (Current Phase)
* **Goal:** Ingest and analyze all review documents (`review1.docx`, `review2.docx`, `review3.docx`), resolve evolutionary conflicts, establish the single source of truth, construct the project directory tree, and deliver the 9 baseline architecture documents.
* **Deliverables:**
  1. `docs/document_inventory.md`
  2. `docs/requirements_traceability.md`
  3. `docs/architecture_baseline.md`
  4. `docs/business_rules.md`
  5. `docs/database_design.md`
  6. `docs/api_contracts.md`
  7. `docs/state_transition_reference.md`
  8. `docs/conflict_and_open_questions.md`
  9. `docs/implementation_roadmap.md`
  10. Project directory structure (`backend/`, `frontend/`, `workers/`, `storage/`, `scripts/`, `docs/`).
* **Gate Check:** Present baseline to user; **AWAIT EXPLICIT USER APPROVAL** before generating any application code.

---

### Phase 1: Project Foundation & Development Environment
* **Goal:** Configure backend and frontend skeletons, environment configuration, database connectivity, and testing harness.
* **Tasks:**
  * Define `pyproject.toml` / `requirements.txt` with FastAPI, Pydantic, SQLAlchemy 2.0, Alembic, asyncpg/psycopg, pytest, bcrypt, python-multipart.
  * Define `.env.example` with database URLs, JWT/secret keys, and resource capacity limits.
  * Set up Alembic migration environment in `backend/alembic`.
  * Configure testing infrastructure with `pytest`, `pytest-asyncio`, and test database fixtures.
  * Initialize Vite + React + TypeScript configuration in `frontend/`.
* **Verification:** Run `pytest` skeleton check; verify database connection string loading.

---

### Phase 2: Database Schema & Engine 3 (Transaction-Safe Resource Allocation)
* **Goal:** Implement the authoritative owner of system compute resources and verify ACID guarantees.
* **Tasks:**
  * Implement SQLAlchemy 2.0 ORM models for all 15 tables (`resources`, `allocations`, `allocation_items`, `allocation_audit`, `jobs`, `attempts`, etc.).
  * Author Alembic initial migration script generating the exact BCNF schema, constraints, check constraints (10% reserve), and partial unique indexes.
  * Implement E3 engine service (`backend/app/engines/e3_allocation/`):
    * `snapshot()`: Non-locking advisory query of free capacity.
    * `allocate(job_id, vector)`: Atomic transaction with `SELECT ... FOR UPDATE` in ascending `resource_id` order, 90% capacity ceiling re-check, best-fit GPU placement, allocation and audit row creation.
    * `release(job_id)`: Idempotent atomic release transaction decrements allocated counters, marks allocation released, and logs audit record.
    * `reconcile()`: Verification query ensuring `allocated == SUM(allocation_items)`.
* **Testing & Verification:**
  * Concurrency test: 2 competing transactions attempting to allocate the last available unit of CPU/GPU; assert exactly 1 commits, 1 rolls back.
  * 100 repeated stress allocations; assert 0 over-allocation events (NFR-06).
  * Forced failure test: mid-transaction crash asserts 0 partial writes.
  * Idempotency test: calling release twice returns `ALREADY_RELEASED` with 0 capacity change.

---

### Phase 3: Engine 4 Foundation (Identity, Job States & Heartbeats)
* **Goal:** Implement user authentication, role-based authorization, immutable state history, and heartbeat monitoring.
* **Tasks:**
  * Implement E4 auth service (`backend/app/engines/e4_monitoring/`):
    * User password hashing (salted bcrypt) and session token generation/hashing.
    * RBAC dependency injection middleware enforcing Student, Faculty, and Admin permissions.
  * Implement state tracker with finite-state machine validation:
    * Enforce legal state transitions (`queued -> admitted -> allocated -> running -> completed/failed/cancelled -> released`).
    * Write transition events to append-only `job_state_history`.
  * Implement heartbeat monitor and worker liveness tracker:
    * `worker_liveness` ingestion endpoint (every 2s).
    * Background sweep (every 1s) checking `now - last_beat_at > 6.0s`.
    * Late heartbeat suppression for marked-lost workers.
  * Implement WebSocket live event broadcaster (`/ws/events`).
* **Testing & Verification:**
  * Auth unit tests: valid login, invalid password, expired token.
  * RBAC tests: Student accessing Admin route returns 403 Forbidden.
  * State transition tests: attempt illegal transition (`queued -> running`); assert rejected.
  * Heartbeat timeout test: simulate worker silence for 6.1s; assert marked `lost`.

---

### Phase 4: Engine 2 (Workload Scheduling Engine)
* **Goal:** Implement workload intake, queue structures, policy selection, and admission cycles.
* **Tasks:**
  * Implement request validator: validate bounds for CPU, RAM, VRAM, and duration; assign unique sequential `job_id`.
  * Implement need class derivation: derive `need_class` from workload type and active lab sessions.
  * Implement dual-index queue data structures:
    * FIFO linked list preserving arrival order.
    * Indexed Binary Min-Heap keyed on `(need_class, submitted_at, job_id)`.
    * Hash map indexing `job_id` for $O(1)$ lookup and cancellation.
  * Implement scheduling policies:
    * FCFS policy with head-of-line blocking.
    * Priority-by-Need policy evaluating candidates in heap order.
  * Implement 60-second anti-starvation guard.
  * Implement admission cycle ticking every 0.5s and reacting to E3 `capacity_changed` events.
* **Testing & Verification:**
  * Validation batch V1 (1,000 synthetic requests); assert validation accuracy $\ge 99\%$.
  * FCFS arrival ordering verification.
  * Priority-by-Need ordering and tie-breaking tests.
  * Starvation guard test: waiting job $\ge 60$s admitted as sole candidate.
  * Refused allocation test: job keeps original arrival time and queue position.

---

### Phase 5: Engine 1 (Process Execution & Control Engine)
* **Goal:** Implement worker supervisor, sandbox controls, time-limit enforcement, and code evaluation pipeline.
* **Tasks:**
  * Implement execution dispatcher and worker supervisor (`backend/app/engines/e1_execution/`):
    * Launch worker process in dedicated container / cgroups v2 sandbox with CPU share, RAM limit, swap off, `pids.max = 64`, no network, read-only root.
    * Forward supervisor heartbeats to E4 every 2s.
  * Implement stop-and-confirm manager:
    * Send `SIGTERM`, wait 2s, send `SIGKILL`; inspect process tree to confirm zero leftover processes before signaling release.
  * Implement wall-clock time-limit timer.
  * Implement code evaluation runner:
    * Compile submitted source code inside sandbox.
    * Execute against test cases inside sandbox; compare outputs in trusted evaluator outside sandbox.
    * Classify verdicts (Accepted, Wrong Answer, Compilation Error, Runtime Error, TLE, MLE).
* **Testing & Verification:**
  * Normal execution test: exit code 0, standard output captured.
  * Timeout enforcement test: 100 jobs running infinite loops; assert 100% terminated and classified as `failed: timeout` (NFR-10).
  * Memory limit test: program allocating memory beyond limit terminated and classified as `failed: memory limit`.
  * Reference set R1 (20 benchmark programs); assert verdict accuracy $\ge 99\%$ (NFR-03).

---

### Phase 6: Engine Integration & Failure Recovery
* **Goal:** Wire all four engines together into an integrated application server, implement the multi-step recovery coordinator, and verify end-to-end workflows.
* **Tasks:**
  * Connect full pipeline: Request $\rightarrow$ E4 $\rightarrow$ E2 $\rightarrow$ E3 $\rightarrow$ E1 $\rightarrow$ E4 $\rightarrow$ E3 $\rightarrow$ E2.
  * Implement 4-step recovery workflow in E4:
    1. Detect worker loss ($>6$s).
    2. Instruct E1 to stop all worker processes and confirm termination.
    3. Instruct E3 to release resources.
    4. If `retry_count < 2`, requeue job via E2 with original arrival time; else mark permanently failed.
  * Implement platform boot reconciliation: clean up orphaned running jobs on server startup.
  * Implement host-health guard: pause admission on memory pressure, resume upon stabilization.
* **Testing & Verification:**
  * Workflow 1: Submit $\rightarrow$ Queue $\rightarrow$ Allocate $\rightarrow$ Execute $\rightarrow$ Complete $\rightarrow$ Release.
  * Workflow 2: Submit $\rightarrow$ Queue $\rightarrow$ Allocate $\rightarrow$ Overrun $\rightarrow$ Timeout $\rightarrow$ Release.
  * Workflow 3: Force kill worker $\rightarrow$ Heartbeat timeout (6s) $\rightarrow$ Stop confirmed $\rightarrow$ Released $\rightarrow$ Requeued (total recovery $\le 10$s, NFR-08).
  * Workflow 4: Cancellation while queued vs cancellation while running.
  * Workflow 5: Host unhealthy $\rightarrow$ admissions pause $\rightarrow$ host healthy $\rightarrow$ admissions resume.

---

### Phase 7: Frontend Web Application (Glassmorphism & Tactile Depth)
* **Goal:** Build a complete, responsive React web application implementing the Glassmorphism & Tactile Depth design language, connected to live backend APIs and WebSocket feed.
* **Design System Tokens:**
  * Frosted glass cards: `background: rgba(15, 23, 42, 0.65)`, `backdrop-filter: blur(16px)`, `border: 1px solid rgba(255, 255, 255, 0.08)`.
  * Palette: Midnight navy `#0a0f1d`, deep blue `#0f172a`, vibrant cyan `#06b6d4`, electric violet `#8b5cf6`, status emerald `#10b981`, amber `#f59e0b`, rose `#f43f5e`.
  * Tactile depth: Soft layered shadows (`0 8px 32px 0 rgba(0, 0, 0, 0.37)`), subtle geometric background meshes, micro-interactions.
* **Pages Implemented:**
  1. Login Page (`/login`)
  2. Student Dashboard (`/student`)
  3. Faculty Dashboard (`/faculty`)
  4. Administrator Console (`/admin`)
  5. Workload Submission Page (`/submit`)
  6. My Jobs & Results (`/jobs`)
  7. Job Details & Execution Trace (`/jobs/:id`)
  8. Queue Monitoring Console (`/queue`)
  9. Resource Utilization Dashboard (`/resources`) — visual gauges for CPU, RAM, and individual GPU VRAM
  10. Live System Monitor (`/monitor`) — real-time WebSocket feed
  11. Failure & Recovery History (`/recovery`)
  12. Lab Session & Problem Management (`/faculty/sessions`, `/faculty/problems`)
  13. Scheduling Policy Admin (`/admin/policy`)
* **Testing & Verification:**
  * Live WebSocket push updates dashboard without browser refresh ($\le 2$s latency, NFR-09).
  * Role-based view filtering (Student sees only own jobs).
  * Responsive layout verified across desktop, tablet, and mobile breakpoints.

---

### Phase 8: Final Validation, Benchmark Suites & Deliverables
* **Goal:** Execute the full automated test suite, run institutional benchmark profiles, generate test reports, and prepare deployment deliverables.
* **Benchmark Executions:**
  * **Validation Batch V1:** 1,000 requests testing validation accuracy ($\ge 99\%$).
  * **Throughput Benchmark B1:** 500 heterogeneous jobs measuring sustained completions per minute ($\ge 50$ jobs/min, NFR-02).
  * **Saturation Benchmark B2:** High-concurrency saturation comparing FCFS vs Priority-by-Need utilization (CPU $\ge 70\%$, RAM $\ge 60\%$, GPU $\ge 60\%$, NFR-04).
  * **Failure Suites F1 & F2:** Worker crash recovery and concurrent failure handling ($\le 10$s recovery, NFR-08).
  * **Reference Set R1:** 20 code evaluation reference programs measuring verdict accuracy ($\ge 99\%$, NFR-03).
* **Deliverables:**
  * Test execution reports saved in `docs/test-reports/`.
  * Complete source code for all 4 engines, backend, and frontend.
  * Comprehensive `README.md` with installation, database setup, and execution instructions for Ubuntu 24.04 LTS.
