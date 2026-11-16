# Sprint 2 Commit References & Traceability Log

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  
**Milestone:** Gate 3 / Sprint 2  

| Engine / Component | Module Description | File Paths | Key Commit / Checkpoint |
| :--- | :--- | :--- | :--- |
| **System Baseline** | Initial 4-engine architecture baseline | `backend/app/main.py`, `backend/app/core/orchestrator.py` | `cca7876` |
| **E1 Execution** | Sandbox runner, stop-confirm, code evaluation | `backend/app/engines/e1_execution/*` | `cca7876` |
| **E2 Scheduling** | FIFO queue, min-heap, need-class derivation, starvation guard | `backend/app/engines/e2_scheduling/*` | `cca7876` |
| **E3 Allocation** | Transactional row-locking, best-fit GPU, 10% reserve, release | `backend/app/engines/e3_allocation/*` | `cca7876` |
| **E4 Monitoring** | RBAC, state history, heartbeats, recovery, health guard | `backend/app/engines/e4_monitoring/*` | `cca7876` |
| **Hardware & Networking** | Dynamic hardware detection, server/client LAN configuration | `backend/app/core/hardware.py`, `backend/app/api/v1/system.py` | Pending Stage 1 |
| **Client Simulator** | CLI multi-client workload submitter | `scripts/client_simulator.py` | Pending Stage 1 |
| **Frontend UI** | Glassmorphism & Tactile Depth redesign, theme switch, engine views | `frontend/src/*` | Pending Stage 7 |
