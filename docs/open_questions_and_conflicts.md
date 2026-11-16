# Open Questions, Architectural Conflicts & Resolution Register

**Project Name:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Status:** Baseline Audited  

---

## 1. Resolved Historical Conflicts (from S0 to Gate 2)

| Conflict ID | Issue / Topic | Document A Position | Document B Position | Approved Resolution & Source of Truth |
| :--- | :--- | :--- | :--- | :--- |
| **CONF-01** | **Resource Capacity Representation** | S0 proposed separate tables for CPU, RAM, and GPU. | S1/Gate 2 (DOC-03) unified resources into a single `resources` table. | **Approved Baseline:** Single unified `resources` table with `kind` (`cpu`, `ram`, `vram`), `gpu_index`, `total`, `reserved`, `allocated`. Pure integer units (millicores, MiB). |
| **CONF-02** | **Admitted vs Allocated Distinction** | S0 sometimes used "Admitted" and "Allocated" interchangeably. | S1/Gate 2 established strict FSM with distinct `ADMITTED` and `ALLOCATED` states. | **Approved Baseline:** `ADMITTED` = E2 scheduler has selected the candidate from queue. `ALLOCATED` = E3 has committed the row locks and resource vector. |
| **CONF-03** | **Liveness Sweep Interval** | An earlier test script used a 2.0s liveness sweep. | Gate 2 Review 3 explicitly mandated a 1.0s liveness sweep with 2.0s worker heartbeats and 6.0s loss threshold. | **Approved Baseline:** E4 liveness sweep runs every 1.0 second. Heartbeat timeout is strictly > 6.0 seconds (3 missed beats). |
| **CONF-04** | **Reconciliation during Active Jobs** | Preliminary proposal allowed automated repair whenever drift was detected. | Review feedback strictly prohibited blind capacity resetting while jobs are running. | **Approved Baseline:** Active job reconciliation guard raises `RuntimeError` if drift repair is attempted while jobs are in `running` state. |

---

## 2. Active Technical Gaps & Environmental Boundaries

| Gap ID | Topic | Current State (Windows Workstation) | Reference Requirement (Ubuntu 24.04 Target) | Status & Plan |
| :--- | :--- | :--- | :--- | :--- |
| **GAP-01** | **PostgreSQL Concurrency Testing** | Host port 5432 has no active PostgreSQL daemon; unit tests run against SQLite with table locks. | Real 2-session concurrency testing with `SELECT ... FOR UPDATE` row locks. | **Action:** Documented as `BLOCKED` on Windows dev; automated setup provided in `scripts/ubuntu2404_setup.sh`. Docker compose provided for local development. |
| **GAP-02** | **Linux cgroups v2 & Docker Sandbox** | Windows development host uses Win32 Toolhelp process-group termination fallback. | Linux cgroups v2 (`cpu.max`, `memory.max`, `pids.max=64`) and Docker `--network none`. | **Action:** Dual-mode `SandboxRunner` architecture preserved. Windows process-group is explicitly labelled as host fallback and never claimed as cgroups v2. |
| **GAP-03** | **Hardware Detection vs Fixed Seeds** | Backend seeds 32 vCPU, 128 GB RAM, 2x GPUs benchmark spec if empty. | Central server laptop must detect its actual physical host hardware (psutil/OS APIs) and report zero/unavailable if no GPU exists. | **Action:** Implement dynamic host hardware detector (`app.core.hardware`) to report real laptop specifications, with admin override for benchmark emulation. |
| **GAP-04** | **Multi-Client Visibility & Network Binding** | Backend binds to `0.0.0.0:8000`, but client setup, connection indicator, and multi-client demonstrator were missing. | Multiple laptops connect via Wi-Fi/LAN, submit jobs, and observe server resource allocation in real time. | **Action:** Implement dynamic LAN IP discovery, client simulator CLI, and client/server operating modes in the frontend. |
