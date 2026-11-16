# Central Server Setup & Deployment Guide

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Role:** Central Server Laptop (Hosts Computing Resources, Database, Backend, and Orchestrator)

---

## 1. Overview

The **Central Server Laptop** is the central computing authority in the CRO platform. It:
1. Detects and manages its actual physical CPU cores and RAM (plus GPUs if installed).
2. Runs the PostgreSQL transactional database (or local development database).
3. Executes the FastAPI backend running the 4 engines (E1, E2, E3, E4) and background loops.
4. Hosts the Vite frontend web application.
5. Receives all workload submissions from client laptops over the local network (LAN / Wi-Fi).
6. Executes all accepted workloads locally using its own resources.

---

## 2. Server Prerequisites

- **Python:** 3.11+ (Python 3.12 / 3.13 supported)
- **Node.js:** v18+ or v20+ with npm
- **Database:** PostgreSQL 16 (or local SQLite during development)
- **Network:** Connected to local Wi-Fi or Ethernet LAN

---

## 3. Step-by-Step Server Startup Procedure

### Step 1: Discover Server LAN IP Address
Open a terminal and find your laptop's Wi-Fi / Ethernet IPv4 address:
- **Windows (PowerShell):**
  ```powershell
  ipconfig | Select-String "IPv4 Address"
  ```
- **Linux (Ubuntu):**
  ```bash
  hostname -I | awk '{print $1}'
  ```
*Example observed LAN IP:* `192.168.29.184`

### Step 2: Configure Environment Variables
Copy `.env.example` to `.env` or verify the default `.env` file:
```ini
ENVIRONMENT=development
PORT=8000
CAPACITY_MODE=real_hardware
```
*Note:* `CAPACITY_MODE=real_hardware` automatically detects your laptop's real CPU cores and RAM and applies the mandatory 10% reserve.

### Step 3: Start the Backend Server (Terminal 2)
In the project root, start the FastAPI server bound to all network interfaces (`0.0.0.0`):
```powershell
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload
```
**Expected Server Log Output:**
```
INFO:     Started server process [PID]
INFO:     cro.main: Initializing database schema and authoritative seeds...
INFO:     cro.orchestrator: Admission cycle loop started (500ms cycle).
INFO:     cro.orchestrator: Heartbeat sweep loop started (1.0s sweep, 6.0s loss threshold).
INFO:     cro.orchestrator: Host health monitor loop started (5.0s cycle).
INFO:     Application startup complete.
INFO:     Uvicorn running on http://0.0.0.0:8000
```

### Step 4: Start the Frontend Application (Terminal 3)
In a separate terminal, start the Vite development server bound to the local network:
```powershell
cd frontend
npm run dev -- --host 0.0.0.0 --port 5173
```
**Expected Frontend Log Output:**
```
  VITE v6.0.5  ready in 250 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: http://192.168.29.184:5173/
```

---

## 4. Verifying Server Operation

Open your browser on the server laptop and visit:
- **Frontend Dashboard:** `http://localhost:5173`
- **System Info Endpoint:** `http://localhost:8000/api/system/info`
- **Interactive API Documentation:** `http://localhost:8000/docs`

The system will display the detected hardware of your laptop:
- Hostname and OS
- Server LAN IP
- Detected Logical CPU Cores and Model
- Detected Physical and Available RAM
- GPU Devices (0 if no NVIDIA GPU is present)
