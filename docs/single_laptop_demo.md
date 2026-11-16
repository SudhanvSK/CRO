# Single-Laptop Demonstration Runbook (Terminals 1 to 6)

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Purpose:** Demonstrate Central Server & Multiple Concurrent Clients from a Single Laptop

---

## 1. Overview

During development, testing, and grading evaluation, you can demonstrate the complete server-client orchestration architecture from **one laptop** by running separate VS Code terminal instances.

Each terminal represents a distinct architectural entity:
- **Terminal 1:** PostgreSQL Service (or SQLite fallback)
- **Terminal 2:** FastAPI Backend Server & Multi-Engine Orchestrator
- **Terminal 3:** React + Vite Frontend Web Dashboard
- **Terminal 4:** Client A Simulator (Student 1 / Exam Workload)
- **Terminal 5:** Client B Simulator (Student 2 / Lab Workload)
- **Terminal 6:** Client C Simulator (Student 3 / Compute Workload)

---

## 2. Terminal-by-Terminal Execution Guide

```
+-----------------------------------------------------------------------------------------+
|                                    VS CODE TERMINALS                                    |
|                                                                                         |
|  [TERMINAL 1]            [TERMINAL 2]            [TERMINAL 3]                           |
|  Database Engine         FastAPI Backend         Vite Frontend                          |
|  (PostgreSQL 5432)       (0.0.0.0:8000)          (0.0.0.0:5173)                         |
|  Authoritative Ledger    E1, E2, E3, E4 Engines  Glassmorphism UI                       |
|                                                                                         |
|  [TERMINAL 4]            [TERMINAL 5]            [TERMINAL 6]                           |
|  Client A Simulator      Client B Simulator      Client C Simulator                     |
|  Student 01FE24BCS114    Student 01FE24BCS034    Student 01FE24BCS005                   |
|  Requests 1 Core, 512M   Requests 2 Cores, 1024M Requests 4 Cores, 2048M                |
+-----------------------------------------------------------------------------------------+
```

---

### Terminal 1: Database (PostgreSQL)
*If PostgreSQL is installed locally:*
```powershell
# Verify PostgreSQL is active on port 5432
Test-NetConnection -ComputerName localhost -Port 5432
```
*If using SQLite development mode:* No separate command needed; the backend handles `cro_local.db` automatically.

---

### Terminal 2: Central Server Backend
```powershell
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
```
**Expected Output:**
```
INFO: cro.main: Initializing database schema and authoritative seeds...
INFO: cro.orchestrator: Admission cycle loop started (500ms cycle).
INFO: cro.orchestrator: Heartbeat sweep loop started (1.0s sweep, 6.0s loss threshold).
INFO: Uvicorn running on http://0.0.0.0:8000
```

---

### Terminal 3: Frontend Server
```powershell
cd frontend
npm run dev -- --host 0.0.0.0 --port 5173
```
**Expected Output:**
```
  ➜  Local:   http://localhost:5173/
  ➜  Network: http://<YOUR_LAN_IP>:5173/
```
Open `http://localhost:5173` in your browser. Leave this window visible on one side of your screen to observe live resource allocation bars and queue movement.

---

### Terminal 4: Client A Simulator
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-A (Exam)" --user 01FE24BCS114
```
1. Client A connects and displays detected server hardware.
2. Select **Option 1**: Submit CPU Workload (1 Core, 512 MiB RAM).
3. Observe Job created in `queued` $\rightarrow$ `admitted` $\rightarrow$ `allocated` $\rightarrow$ `running` $\rightarrow$ `completed`.
4. Observe the live resource allocation bar on the browser screen increase and decrease accordingly.

---

### Terminal 5: Client B Simulator
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-B (Lab)" --user 01FE24BCS034
```
1. Select **Option 2**: Submit Compute Workload (2 Cores, 1024 MiB RAM).
2. Observe simultaneous competition between Client A and Client B for the central server's CPU and RAM pools.

---

### Terminal 6: Client C Simulator
```powershell
python scripts/client_simulator.py --server http://127.0.0.1:8000 --client-id "Client-C (Batch)" --user 01FE24BCS005
```
1. Select **Option 4**: Submit Custom Workload with higher resources.
2. If resources are temporarily saturated by Client A and Client B, observe Client C wait in the queue.
3. As soon as Client A completes and E3 releases resources, observe Client C immediately admitted by the 500ms admission cycle.

---

## 3. Key Observations for Reviewers

- **Zero Client Backend:** Terminals 4, 5, 6 run only the lightweight client script; they have no database.
- **Shared Capacity Ledger:** All clients draw from the exact same pool on the central server.
- **Transaction Safety:** Competing allocations are serialized and locked atomically in ascending `resource_id` order.
- **Live Event Synchronization:** The browser UI in Terminal 3 updates in real-time via WebSockets as clients submit jobs in Terminals 4, 5, and 6.
