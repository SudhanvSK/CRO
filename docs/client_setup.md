# Client Laptop Setup & Connection Guide

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Role:** Client Laptop (Submits Workloads, Monitors Execution, Displays Results)

---

## 1. Overview

Client laptops connect to the **Central Server Laptop** over the local Wi-Fi or Ethernet network. 

**Critical Architectural Principle:**  
Client laptops **do not** require their own backend, PostgreSQL database, or local compiler. All computing resources, validation, scheduling, transactional row-locking, and workload execution occur **exclusively on the Central Server Laptop**. The client only submits requests and receives real-time results.

---

## 2. Option A: Browser-Based Web Access (Recommended)

1. Connect the client laptop to the **same Wi-Fi or Ethernet network** as the Central Server Laptop.
2. Open any modern web browser (Chrome, Edge, Firefox, Safari).
3. Navigate to the server's network address:
   ```text
   http://<SERVER_LAN_IP>:5173
   ```
   *(Example: `http://192.168.29.184:5173`)*
4. The client will display the **CRO Client Interface**:
   - Connection status pill (Green = Connected to Central Server).
   - Display of the Central Server's identity and IP address.
   - Login form.
5. Authenticate using pre-seeded test accounts:
   - **Student:** `01FE24BCS114` / `StudentPassword123`
   - **Faculty:** `faculty1` / `FacultyPassword123`
   - **Admin:** `admin` / `AdminPassword123`
6. Click **Submit Workload** to request server CPU, RAM, or GPU resources.

---

## 3. Option B: Command-Line Simulator Client (Terminal Access)

For automated submissions, script testing, or multi-terminal demonstrations, use the standalone `scripts/client_simulator.py` script.

### Running from a Client Laptop:
Requirements: Python 3.8+ (standard library only; no extra pip packages required).

```bash
python scripts/client_simulator.py --server http://<SERVER_LAN_IP>:8000 --client-id "Client-Laptop-2" --user 01FE24BCS114
```

### Interactive Actions Available in CLI:
- **Preset 1:** Submit CPU-Intensive Workload (1 Core, 512 MiB RAM)
- **Preset 2:** Submit Compute Workload (2 Cores, 1024 MiB RAM)
- **Preset 3:** Submit GPU Workload (if available on server)
- **Preset 4:** Submit Custom Workload with declared limits
- **Preset 5:** View My Submitted Jobs and Live States
- **Preset 6:** Refresh Server Hardware Telemetry

---

## 4. Troubleshooting Connectivity

| Symptom | Cause | Solution |
| :--- | :--- | :--- |
| `Connection timed out` or `Cannot reach server` | Firewall blocking port 5173 or 8000 on server laptop. | On Server Laptop, allow port 8000 and 5173 in Windows Firewall / UFW. |
| `Network unreachable` | Devices are on different Wi-Fi subnets (e.g. Guest Wi-Fi isolation). | Connect both laptops to the same Wi-Fi SSID or mobile hotspot. |
| `WebSocket disconnected` | Browser security restriction on mixed content. | Ensure URL uses `http://` and `ws://` consistently. |
