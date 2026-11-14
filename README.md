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

---

## 5. Getting Started

### Local Setup (Backend)
1. Clone the repository:
   ```bash
   git clone <repo_url>
   cd computing-resource-orchestrator
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python -m venv venv
   source venv/bin/activate  # On Windows: .\venv\Scripts\activate
   ```
3. Install backend dependencies:
   ```bash
   pip install -r backend/requirements.txt
   ```
4. Copy the environment configuration:
   ```bash
   cp .env.example .env
   ```
5. Run tests:
   ```bash
   pytest backend/tests
   ```
6. Start backend development server:
   ```bash
   uvicorn app.main:app --app-dir backend --reload --port 8000
   ```

### Docker Compose
Run the entire platform (PostgreSQL, Backend, Frontend) with one command:
```bash
docker compose up --build
```
* **Frontend Web Dashboard:** http://localhost:3000
* **API Documentation (Swagger UI):** http://localhost:8000/docs
