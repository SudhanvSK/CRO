# Document Inventory & Stage Evolution Baseline

**Project Name:** Computing Resource Allocation & Utilization Orchestration System  
**Theme:** Theme 11 – Concurrent Resource Orchestration & Transaction-Safe Monitoring  
**Team Number:** Team 10  
**Team Members:**
- Sagar Narasannavar – 01FE24BCS005 (Student A, E3 Owner)
- Aniruddh Naik – 01FE24BCS034 (Student B, E4 Owner)
- Sudhanv Kulkarni – 01FE24BCS114 (Student C, E2 Owner)
- Abhishek Kuri – 01FE24BCS120 (Student D, E1 Owner)

**Guide:** Dr. Vijayalakshmi M.  
**Target Platform:** Ubuntu 24.04 LTS (Benchmark Reference: 32 vCPU, 128 GB RAM, 2x GPUs with 16 GB VRAM each)

---

## 1. Document Inventory

The following authoritative documents govern the project baseline:

| Doc ID | Document Title & Version | Review / Gate Stage | Date | Key Scope & Artifacts | Primary Focus |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DOC-01** | `review1.docx` (Stage S0: Problem Definition & Need Identification) | Stage S0 / Gate 0 / Review 1 | 09-10-2026 | Steps 1 through 7: Problem, Stakeholders, AS-IS & TO-BE workflows, Objectives, In/Out of Scope, Feasibility, Risks (R1–R8). | Needs analysis, foundational course mapping, initial problem framing. |
| **DOC-02** | `review2.docx` (Stage S1: Functional Requirements Engineering) | Stage S1 / Gate 1 / Review 2 | 05-10-2026 / 11-10-2026 | Engine decomposition (E1–E4), SRS with 15 FRs and 10 NFRs, Use Cases UC-01 to UC-10, Acceptance criteria, RTM, Engine description sheets. | Formal requirements, engine boundaries, use case diagrams, verification methods. |
| **DOC-03** | `review3.docx` (Chapter 4: Sprint 1 Student Handbook — Complete Solution Design) | Stage S2–S3 / Gate 2 / Review 3 | Weeks 6–9 (05-11-2026) | Overall 3-layer architecture, Engine Interaction, E1–E4 internal architectures, Sequence Diagrams (Parts 1 & 2), Relational Schema (15 tables in BCNF), State Diagram, Activity Diagram, E2 Selection Algorithm Flowchart & Pseudocode, Wireframes, API specs, Annex A Design Decisions. | Complete architectural design, formal schema, algorithms, message protocols, design justifications. |

---

## 2. Review-by-Review Document Analysis

### 2.1 DOC-01: Stage S0 (Review 1 / Gate 0)
* **Stage & Context:** Initial problem formulation and feasibility analysis.
* **Problem Identification:** Lack of unified coordination on shared departmental servers; fragmented tools, manual resource checking, race conditions during concurrent allocation, stale records after failures, lack of isolation for submitted code.
* **Core Foundational Course Alignments:**
  * *Computer Networks:* Client-server, HTTP/REST, TCP reliability, WebSockets, heartbeats.
  * *Discrete Mathematical Structures:* Sets, relations, partial/total orders, propositional logic.
  * *Data Structures & Algorithms:* FIFO queues, Min-Heaps (priority queue), Hash Maps, greedy scheduling.
  * *Database Management Systems:* Relational schema, ACID transactions, row-level locking (`SELECT ... FOR UPDATE`), recovery, audit logging.
  * *Operating Systems:* Processes/threads, CPU/RAM resource limits, process isolation (cgroups v2, namespaces), signal/timeout handling.
  * *Web Technologies:* Role-based dashboards, REST/JSON APIs, WebSockets for live push.
* **Approved Objectives:** 6 core objectives (Validation, Queue/Scheduling, Transaction-safe allocation/release, OS-controlled execution, Lifecycle monitoring, Failure detection & recovery).
* **Initial KPIs:** Wait time $\le 2\text{ s}$, throughput $\ge 50\text{ jobs/min}$, CPU $\ge 70\%$, RAM $\ge 60\%$, GPU $\ge 60\%$, 0 over-allocations, release time $\le 2\text{ s}$, recovery $\le 10\text{ s}$, dashboard freshness $\le 2\text{ s}$, 10% host safety reserve.
* **Approved Scope Boundaries:**
  * *In-Scope:* CPU/RAM/GPU modeling, queueing with at least 2 policies (FCFS + priority), ACID single-DB allocation, controlled worker execution, code evaluation workload.
  * *Out-of-Scope:* Cloud/K8s distributed clustering, distributed 2PC transactions, AI proctoring, commercial security certification.

### 2.2 DOC-02: Stage S1 (Review 2 / Gate 1)
* **Stage & Context:** Requirements baseline and technical decomposition.
* **Engine Decomposition Rule Applied:** Divided system into 4 distinct engines based on technical mechanism and state ownership:
  * **E1 (Abhishek Kuri):** Process Execution & Control Engine (OS limits, worker isolation, code evaluation).
  * **E2 (Sudhanv Kulkarni):** Workload Scheduling Engine (Validation, Job ID, pending queue, FCFS & priority by need, capacity fit check).
  * **E3 (Sagar Narasannavar):** Transaction-Safe Resource Allocation Engine (Capacity table, row-locked allocation/release, 10% reserve, audit logging).
  * **E4 (Aniruddh Naik):** Job Monitoring & Recovery Engine (Auth/RBAC, state history, heartbeats, worker failure detection, recovery coordinator, host health, live dashboard).
* **Approved Requirements:** 15 Functional Requirements (FR-01 to FR-15) and 10 Non-Functional Requirements (NFR-01 to NFR-10).
* **Use Cases Formalized:** UC-01 through UC-10 mapped to actors (Student, Faculty, Admin, Automated Workload Source, Timers, Workers).

### 2.3 DOC-03: Stage S2–S3 (Review 3 / Gate 2)
* **Stage & Context:** Detailed solution design and partial implementation blueprint.
* **Architectural Decisions (Annex A):**
  * 3-Tier Layered Architecture: Upper (Web UI), Middle (Single-Host Modular Application Server in Python/FastAPI), Backend (PostgreSQL + Job File Store + Execution Host).
  * Single modular server over microservices: avoids distributed failure modes and network overhead on a single host.
  * Shared PostgreSQL as the single source of truth: row-level locking in fixed `resource_id` order to eliminate deadlocks.
  * Pure integer resource units: millicores (CPU), MiB (RAM & VRAM) to eliminate floating-point rounding errors.
  * Worker isolation: Container/cgroups v2 with non-root, read-only root, no network, swap disabled, and explicit `pids.max`.
  * Heartbeat interval: 2 seconds; timeout: 6 seconds (3 missed beats); recovery trigger: stop $\rightarrow$ confirm $\rightarrow$ release $\rightarrow$ requeue (max 2 retries).
  * Relational Schema: 15 tables strictly normalized to BCNF with table ownership cleanly segregated by engine.

---

## 3. Source Priority & Conflict Resolution Rules

1. **Latest Approved Review Takes Precedence:** DOC-03 (Gate 2 / Review 3) supercedes earlier proposals from DOC-01 and DOC-02 where refinements occurred (e.g., exact 15-table BCNF schema, precise queue data structures, REST/WebSocket API endpoints).
2. **Strict Engine Ownership:** No engine may directly insert, update, or delete rows in a table owned by another engine. All cross-engine communication must proceed via defined application-layer interfaces and events.
3. **Historical Requirements Retention:** Requirements defined in S1 (FR-01 to FR-15, NFR-01 to NFR-10) remain binding in their entirety. No requirement was deprecated.
4. **Distinction Between Approved Specs vs Proposed Implementation:**
   * *Approved Specifications:* Database schema (15 tables), locking rules, 10% reserve, scheduling policies (FCFS, Priority by Need), state machine transitions, timeout periods.
   * *Implementation Choices:* FastAPI backend framework, React + Vite frontend with Glassmorphism, SQLAlchemy 2.0 ORM, Alembic migrations, Docker / cgroups v2 sandbox runners.
