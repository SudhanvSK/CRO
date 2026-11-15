# Computing Resource Allocation & Utilization Orchestration System

**Theme:** Concurrent Resource Orchestration & Transaction-Safe Monitoring (Theme 11)  
**Team:** Team 10  
**Institution:** KLE Technological University  
**Guide:** Dr. Vijayalakshmi M.  

### Team Members & Engine Ownership:
1. **Sagar Narasannavar (01FE24BCS005)** — Engine 3: Transaction-Safe Resource Allocation
2. **Aniruddh Naik (01FE24BCS034)** — Engine 4: Job Monitoring & Recovery
3. **Sudhanv Kulkarni (01FE24BCS114)** — Engine 2: Workload Scheduling
4. **Abhishek Kuri (01FE24BCS120)** — Engine 1: Process Execution & Control

---

## 1. Project Overview

The Computing Resource Allocation & Utilization Orchestration System is a high-performance, single-host modular orchestration platform designed to manage concurrent and heterogeneous compute workloads (CPU-intensive, memory-intensive, GPU-accelerated, and automated code-evaluation submissions).

The system coordinates limited hardware capacity (benchmark reference: **32 vCPUs, 128 GB RAM, 2x GPUs with 16 GB VRAM each**) through:
* **ACID Transaction-Safe Allocations & Releases:** Row-level locking in strictly ascending order prevents race conditions and deadlocks, while guaranteeing a 10% host safety reserve.
* **Dual Scheduling Policies:** First-Come, First-Served (FCFS) baseline and Priority-by-Need (1–5) with a 60-second anti-starvation guard.
* **Sandboxed Worker Isolation:** Process execution restricted via Linux cgroups v2 / container limits (`cpu.max`, `memory.max`, no swap, `pids.max = 64`, no network, read-only root).
* **Automated Heartbeats & Recovery:** 2-second supervisor heartbeats, 6-second failure detection, and automatic 4-step recovery (stop $\rightarrow$ confirm $\rightarrow$ release $\rightarrow$ requeue, up to 2 retries).
* **Glassmorphism & Tactile Depth UI:** Real-time dashboard powered by WebSockets pushing updates within $\le 2\text{ seconds}$.

---

## 2. System Architecture

```
[ Upper Layer: Web UI & Automated Benchmark Script ]
                         | REST over HTTPS / WebSockets
                         v
[ Middle Layer: FastAPI Single-Host Modular Application Server ]
   ├── E4: Job Monitoring & Recovery (Auth, RBAC, State Tracker, Heartbeats, Recovery)
   ├── E2: Workload Scheduling (Validator, Dual Queue: FIFO + Min-Heap, Policies, Starvation Guard)
   ├── E3: Resource Allocation (Authoritative Capacity, 10% Reserve, Row-Level Locking, Audit)
   └── E1: Process Execution & Control (Sandbox Launcher, Limits, Supervisor, Code Evaluator)
                         |
                         v
[ Backend Layer: PostgreSQL Database (15 Tables in BCNF) + Job File Store + Execution Host ]
```

---

## 3. Technology Stack

* **Backend:** Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2.0 (asyncpg / psycopg2), Alembic.
* **Database:** PostgreSQL 16+ with row-level locking (`SELECT ... FOR UPDATE`), check constraints, and triggers.
* **Frontend:** React 18, Vite, TypeScript, Tailwind CSS with custom Glassmorphism & Tactile Depth design tokens.
* **Execution & Sandbox:** Linux processes, Docker, Linux cgroups v2.
* **Testing:** Pytest, pytest-asyncio, HTTPX.

---

## 4. Documentation Directory

Authoritative design specifications are stored in [`docs/`](docs/):
* [`docs/document_inventory.md`](docs/document_inventory.md) — Document analysis and review stage baseline.
* [`docs/requirements_traceability.md`](docs/requirements_traceability.md) — Requirements Traceability Matrix (15 FRs, 10 NFRs, UC-01 to UC-10).
* [`docs/architecture_baseline.md`](docs/architecture_baseline.md) — Detailed 3-layer architecture and engine decomposition.
* [`docs/business_rules.md`](docs/business_rules.md) — Resource invariants, 10% reserve, need classes, starvation guard, recovery rules.
* [`docs/database_design.md`](docs/database_design.md) — Complete 15-table BCNF schema, keys, constraints, and normalization proof.
* [`docs/api_contracts.md`](docs/api_contracts.md) — REST endpoints, WebSocket schema, and internal engine DTOs.
* [`docs/state_transition_reference.md`](docs/state_transition_reference.md) — Finite-state machine reference and database trigger logic.
* [`docs/conflict_and_open_questions.md`](docs/conflict_and_open_questions.md) — Historical resolution of architectural trade-offs.
* [`docs/implementation_roadmap.md`](docs/implementation_roadmap.md) — 9-phase development plan.
* [`docs/test-reports/benchmark_and_verification_report.md`](docs/test-reports/benchmark_and_verification_report.md) — Verification & Empirical Benchmark Report (V1, B1, B2, F1, R1).

---

## 5. Default Credentials & Role Accounts

The application automatically seeds standard test accounts upon first startup:

| Role | User ID | Password | Permissions & View |
| :--- | :--- | :--- | :--- |
| **Student** | `01FE24BCS114` | `StudentPassword123` | Submit workloads, view own jobs, view results & timeline, cancel own jobs. |
| **Faculty** | `faculty1` | `FacultyPassword123` | Schedule exam/lab sessions (derives Need Class 1/2), create problems & test cases. |
| **Administrator** | `admin` | `AdminPassword123` | Full access, toggle FCFS vs Need policy, pause/resume admission, run reconciliation audit. |

---

## 6. Getting Started

### Local Setup (Backend)
1. Clone the repository and navigate into it:
   ```bash
   cd computing-resource-orchestrator
   ```
2. Activate your virtual environment and install backend dependencies:
   ```bash
   pip install -r backend/requirements.txt
   ```
3. Start the backend server:
   ```bash
   python -m uvicorn app.main:app --app-dir backend --reload --port 8000
   ```
   * **Swagger UI / API Docs:** http://localhost:8000/docs
   * **WebSocket Telemetry Stream:** `ws://localhost:8000/ws/events`

### Local Setup (Frontend)
1. Navigate into `frontend/` and install dependencies:
   ```bash
   cd frontend
   npm install
   ```
2. Start the development server (proxies `/api` and `/ws` to port 8000):
   ```bash
   npm run dev
   ```
   * **Web Dashboard:** http://localhost:3000
3. Build for production:
   ```bash
   npm run build
   ```

### Running Test Suites
Run the full 34-test automated suite (unit, concurrency, and E2E integration tests):
```bash
python -m pytest backend/tests -v
```

### Running Empirical Benchmark Suites
Run the benchmark scripts located in `scripts/benchmarks/`:
```bash
# 1. Validation Performance (1,000 requests, NFR-03)
python scripts/benchmarks/bench_v1_validation.py

# 2. Sustained Throughput (100 jobs, NFR-02)
python scripts/benchmarks/bench_b1_throughput.py

# 3. 60-Second Anti-Starvation Guard (BR-10)
python scripts/benchmarks/bench_b2_starvation.py

# 4. Deterministic 4-Step Worker Recovery (BR-11, BR-12, NFR-08)
python scripts/benchmarks/bench_f1_recovery.py

# 5. Code Evaluation Accuracy Matrix (FR-09)
python scripts/benchmarks/bench_r1_code_eval.py
```

### Docker Compose
Run the entire platform (PostgreSQL, Backend, Frontend) with one command:
```bash
docker compose up --build
```
* **Frontend Web Dashboard:** http://localhost:3000
* **API Documentation (Swagger UI):** http://localhost:8000/docs
