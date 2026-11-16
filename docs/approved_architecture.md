# Approved Architecture Baseline

**Project Name:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Theme:** Theme 11 – Concurrent Resource Orchestration & Transaction-Safe Monitoring  
**Team:** Team 10  
**Department:** School of Computer Science & Engineering, KLE Technological University, Hubballi  
**Guide:** Dr. Vijayalakshmi M.  
**Approved Baseline:** Review 3 / Gate 2 Approved Architecture & Design (DOC-03)

---

## 1. High-Level Architecture Overview

The system is designed as a **Single-Host Modular Computing Server** accessed by **Multiple Client Laptops** over a Local Area Network (LAN / Wi-Fi).

```
+-----------------------------------------------------------------------------------------+
|                                    CLIENT TIER (Laptops)                                |
|  +--------------------+        +--------------------+        +--------------------+     |
|  |   Client Laptop 1  |        |   Client Laptop 2  |        |   Client Laptop 3  |     |
|  | (Student - Exam)   |        | (Student - Lab)    |        | (Student/Faculty)  |     |
|  | React SPA / CLI    |        | React SPA / CLI    |        | React SPA / CLI    |     |
|  +---------+----------+        +---------+----------+        +---------+----------+     |
+------------|-----------------------------|-----------------------------|----------------+
             |                             |                             |
             +--------------------+--------+-----------------------------+
                                  | HTTP REST / WebSocket (LAN)
+---------------------------------v-------------------------------------------------------+
|                       CENTRAL SERVER LAPTOP (Single-Host Modular Engine)                 |
|                                                                                         |
|   +---------------------------------------------------------------------------------+   |
|   |                         FastAPI Application Server                              |   |
|   |   - REST API Gateway (/api/v1/*)                                                |   |
|   |   - WebSocket Broadcast Hub (/ws/events)                                        |   |
|   |   - Host Hardware Discovery (psutil / OS APIs / nvidia-smi)                      |   |
|   +---------------------------------------------------------------------------------+   |
|                                                                                         |
|   +------------------------------------+    +---------------------------------------+   |
|   | E4: Job Monitoring & Recovery      |    | E2: Workload Scheduling Engine        |   |
|   | Owner: Aniruddh Naik               |    | Owner: Sudhanv Kulkarni               |   |
|   | - Session Auth & RBAC              |    | - Workload Validation & Need Class    |   |
|   | - Append-only State History        |    | - FIFO Queue + Min-Heap Priority      |   |
|   | - 2s Supervisor Heartbeat Receiver |    | - 60s Starvation Guard (BR-10)        |   |
|   | - 1s Liveness Sweep (6s loss)      |    | - Advisory Capacity-Fit Evaluation    |   |
|   | - 4-Step Recovery Coordinator      |    | - Admission Loop (500ms cycle)        |   |
|   | - Host Health Admission Guard      |    | - Requeue Management (Max 2 retries)  |   |
|   +-----------------+------------------+    +-------------------+-------------------+   |
|                     |                                           |                       |
|                     |               System Orchestrator         |                       |
|                     +-----------------------+-------------------+                       |
|                                             |                                           |
|   +-----------------------------------------v---------------------------------------+   |
|   | E3: Transaction-Safe Resource Allocation Engine                                 |   |
|   | Owner: Sagar Narasannavar                                                       |   |
|   | - Authoritative Resource Ledger (CPU millicores, RAM MiB, VRAM MiB)              |   |
|   | - 10% Host Reserve Enforcement                                                  |   |
|   | - PostgreSQL Row-Level Locking (SELECT ... FOR UPDATE in ascending resource_id) |   |
|   | - Best-Fit GPU Non-Splitting Placement                                          |   |
|   | - Atomic Rollback on Insufficient Capacity                                      |   |
|   | - Idempotent Release & Audit Logging                                            |   |
|   +-----------------------------------------+---------------------------------------+   |
|                                             | Dispatched Allocation Vector              |
|   +-----------------------------------------v---------------------------------------+   |
|   | E1: Process Execution & Control Engine                                          |   |
|   | Owner: Abhishek Kuri                                                            |   |
|   | - Worker Supervision & Execution Attempt Tracking                               |   |
|   | - Sandbox Isolation Backend (Docker / cgroups v2 on Linux; Win32 on Dev)        |   |
|   | - Resource Limits (cpu.max, memory.max, pids.max=64, wall-clock timeout)        |   |
|   | - Multi-language Compilation & Code Evaluation (C, C++, Python)                 |   |
|   | - Deterministic Stop-and-Confirm Protocol (SIGTERM -> Grace -> SIGKILL -> Poll) |   |
|   +---------------------------------------------------------------------------------+   |
|                                                                                         |
|   +---------------------------------------------------------------------------------+   |
|   | Authoritative Data Layer                                                        |   |
|   | - PostgreSQL Database (15 Relational Tables in BCNF)                            |   |
|   | - Server File Store (/storage/jobs, /storage/problems, /storage/runs)           |   |
|   +---------------------------------------------------------------------------------+   |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Four-Engine Responsibilities & Team Ownership

| Engine ID | Engine Name | Primary Student Owner | Major Course Domain | Core Mandatory Responsibilities |
| :--- | :--- | :--- | :--- | :--- |
| **E1** | Process Execution & Control Engine | **Abhishek Kuri** (01FE24BCS120) | Operating Systems | Worker process dispatch; CPU/RAM/process-count limits; wall-clock timeout enforcement; sandbox isolation; compile & evaluate code workloads against test cases; deterministic stop-and-confirm termination before release. |
| **E2** | Workload Scheduling Engine | **Sudhanv Kulkarni** (01FE24BCS114) | Data Structures & Algorithms, Discrete Math | Workload validation; Job ID generation; FIFO & binary min-heap queue management; need-class derivation; FCFS & Priority-by-Need policies; 60s anti-starvation guard; advisory capacity check; admission loop coordination. |
| **E3** | Transaction-Safe Resource Allocation Engine | **Sagar Narasannavar** (01FE24BCS005) | Database Management Systems | Authoritative host capacity ledger; 10% host safety reserve; atomic allocation & release via PostgreSQL `SELECT FOR UPDATE` in ascending `resource_id` order; best-fit GPU placement (no VRAM splitting); audit logging; reconciliation guard. |
| **E4** | Job Monitoring & Recovery Engine | **Aniruddh Naik** (01FE24BCS034) | Web Technologies, Computer Networks | User authentication & RBAC; 9-state append-only job state history; trusted supervisor heartbeats (2s interval); 1s liveness sweep; 6s loss detection; 4-step recovery coordination; host health admission guard; live WebSocket event hub. |

---

## 3. Communication Protocols & Boundaries

1. **Client-to-Server:** All clients communicate strictly via HTTP REST (`/api/v1/*`) and WebSockets (`/ws/events`). Direct client connections to PostgreSQL are prohibited by network firewall and architecture rules.
2. **Inter-Engine Coordination:** The engines reside within the single-host FastAPI process and communicate via typed in-memory interfaces, database transactions, and event hooks managed by `SystemOrchestrator`.
3. **Database Segregation:** Each table in the PostgreSQL database is owned by exactly one engine:
   - **E1:** `attempts`, `problems`, `test_cases`, `test_results`
   - **E2:** `jobs`, `workload_types`, `lab_sessions`
   - **E3:** `resources`, `allocations`, `allocation_items`, `allocation_audit`
   - **E4:** `users`, `login_sessions`, `job_state_history`, `worker_liveness`
