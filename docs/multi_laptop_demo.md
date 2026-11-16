# Multi-Laptop Demonstration Runbook (LAN / Wi-Fi)

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Purpose:** Demonstrate Computing Resource Orchestration Across 3+ Physical Laptops Over Wi-Fi

---

## 1. Network Topology

```
+-----------------------------------------------------------------------------------------+
|                                    LOCAL WI-FI NETWORK                                  |
|                                                                                         |
|       [CLIENT LAPTOP 1]               [CLIENT LAPTOP 2]               [CLIENT LAPTOP 3] |
|       Student A (Exam)                Student B (Lab)                 Faculty / Admin   |
|       IP: 192.168.29.50               IP: 192.168.29.75               IP: 192.168.29.90 |
|       Browser / CLI                   Browser / CLI                   Browser / CLI     |
|              |                               |                               |          |
|              +-------------------------------+-------------------------------+          |
|                                              |                                          |
|                                              v                                          |
|                                  [CENTRAL SERVER LAPTOP]                                |
|                                  Hostname: CRO-Server                                   |
|                                  IP: 192.168.29.184                                     |
|                                  - FastAPI Backend (Port 8000)                          |
|                                  - Vite Frontend (Port 5173)                            |
|                                  - PostgreSQL Database                                  |
|                                  - E1, E2, E3, E4 Engines                               |
|                                  - Server Host Hardware (16 Cores, 16 GB RAM)           |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Preparation (5 Minutes Before Demonstration)

1. Connect all laptops (Server + Clients) to the **same Wi-Fi router / mobile hotspot**.
2. On the **Server Laptop**:
   - Determine your LAN IP address:
     ```powershell
     ipconfig | Select-String "IPv4 Address"
     ```
     *(Assume example IP: `192.168.29.184`)*
   - Open ports 8000 and 5173 in the firewall if prompted by Windows.
   - Start the backend:
     ```powershell
     uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
     ```
   - Start the frontend:
     ```powershell
     cd frontend
     npm run dev -- --host 0.0.0.0 --port 5173
     ```
   - Open the projector/main display to `http://localhost:5173` showing the **Server Dashboard**.

---

## 3. Step-by-Step Live Demonstration Script

### Act 1: Central Server Hardware Discovery
1. Direct the reviewer's attention to the Server Laptop screen.
2. Point out the **Host Hardware Telemetry Card**:
   - It shows the server laptop's real hostname, CPU model, 16 logical cores, and 16 GB RAM.
   - It shows **Server LAN IP: `192.168.29.184`**.
   - It shows the **10% Safety Reserve**: 1,600 mCPU and 1,602 MiB RAM are held in reserve and cannot be allocated.
   - It shows **Allocatable Pool**: ~14.4 CPU cores and ~14.4 GB RAM available for student workloads.

### Act 2: Client Laptops Connect & Authenticate
1. **Client Laptop 1 (Student Sagar):** Opens `http://192.168.29.184:5173`.
   - Log in as `01FE24BCS005`.
   - The connection pill turns **Green (Connected to 192.168.29.184:8000)**.
2. **Client Laptop 2 (Student Aniruddh):** Opens `http://192.168.29.184:5173`.
   - Log in as `01FE24BCS034`.
3. **Client Laptop 3 (Student Abhishek):** Opens `http://192.168.29.184:5173`.
   - Log in as `01FE24BCS120`.
4. Point out on the Server Laptop:
   - The connected clients count updates live to **3 Connected Clients**.

### Act 3: Simultaneous Submissions & Allocation Contention
1. **Client 1** submits a **CPU-Intensive Workload** requesting **4 CPU cores (4,000 mCPU) and 2 GB RAM (2,048 MiB)**.
   - Client 1 sees Job #101 enter `QUEUED` $\rightarrow$ `ALLOCATED` $\rightarrow$ `RUNNING`.
2. Simultaneously, **Client 2** submits a **Batch Compute Workload** requesting **8 CPU cores (8,000 mCPU) and 4 GB RAM (4,096 MiB)**.
   - Client 2 sees Job #102 admitted and allocated.
3. On the **Server Laptop Dashboard**, observe:
   - Total Allocated CPU increases to **12,000 mCPU (75% of capacity)**.
   - Both Client 1 and Client 2 IP addresses are visible in the Active Jobs table.
   - Both jobs are running as worker processes on the **Server Laptop**, consuming server CPU and RAM.
   - Client laptops have 0% CPU consumption during this process.

### Act 4: Queueing & Priority Scheduling Under Saturation
1. While Jobs #101 and #102 are actively running (holding 12 cores):
   - **Client 3** submits a request for **6 CPU cores (6,000 mCPU)**.
   - The server only has $14.4 - 12.0 = 2.4$ cores remaining.
   - Client 3's request is safely **QUEUED** (Queue position: 1).
2. As soon as Client 1's job finishes on the server:
   - E1 confirms process termination.
   - E3 releases Client 1's 4 cores back to the pool.
   - E2's 500ms admission cycle immediately detects sufficient capacity and allocates Client 3's job.
   - Client 3's browser transitions instantly from `QUEUED` to `RUNNING` via WebSocket push.

### Act 5: Worker Failure & Autonomous Recovery
1. Demonstrate resilience by simulating a worker crash or using the admin panel to trigger recovery.
2. E4 detects missed heartbeats (> 6.0s) and executes the 4-step recovery:
   - Stop leftover processes $\rightarrow$ Release allocation $\rightarrow$ Requeue job $\rightarrow$ Record audit.
3. The client laptop observes its retry count increment and its job safely rescheduled.
