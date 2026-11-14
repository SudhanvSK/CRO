# Conflict Log, Evolutionary Decisions & Open Questions

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  

---

## 1. Evolution of Architectural Decisions Across Reviews

| Architectural Dimension | Review 1 (Stage S0) | Review 2 (Stage S1) | Review 3 (Stage S2–S3, Sprint 1 Handbook) | Final Approved Resolution & Justification |
| :--- | :--- | :--- | :--- | :--- |
| **System Deployment Topology** | Unbounded discussion of distributed server nodes. | Single server prototype acknowledged; boundaries sketched. | Explicitly frozen: **Single-Host Modular Application** in one server process. | **Annex A Decision:** Multiple microservices on a single server introduce network failures, serialization penalties, and two-phase commits. A modular monolithic server running Python/FastAPI maintains ACID transactions locally. |
| **Priority & Scheduling Policy** | Informal notion of user-based priority (e.g. Faculty requests higher priority). | Priority based on workload type introduced. | Formalized: **Need Class (1 to 5)** derived strictly from workload type and lab session status. | **Annex A Decision:** Priority by designation violates fairness (an exam workload submitted by a student must not wait behind faculty practice jobs). Priority is strictly context-driven. |
| **Queue Removal Mechanics** | Hash table lookup mentioned as $O(1)$ lookup. | Priority queue min-heap mentioned. | Min-Heap + FIFO List + Hash Index; explicit note on heap deletion complexity. | **Resolution:** A hash map lookup alone does not make arbitrary min-heap removal $O(1)$. E2 implements an **Indexed Binary Min-Heap** (storing array index in hash map) or lazy deletion with tombstones. |
| **Resource Units** | Decimal vCPU and Gigabytes. | Floating-point capacity modeling discussed. | Strict non-negative integer representation: **Millicores & MiB**. | **Annex A Decision:** Floating-point representations introduce rounding drift across summation invariants. Integer units guarantee exact audit reconciliation. |
| **Audit Logging Architecture** | Separate audit log file or independent service. | Audit table mentioned in SRS. | Single PostgreSQL database, **logged within the exact same ACID transaction**. | **Annex A Decision:** If audit logging is externalized or decoupled, an allocation could commit while audit logging fails. Same-transaction commit guarantees zero consistency drift. |
| **GPU VRAM Isolation & Limits** | Assumption that OS controls / cgroups manage all memory. | VRAM included in resource vector. | Explicit acknowledgement: **cgroups cannot cap GPU VRAM**. | **Annex A & Prompt Rule:** cgroups v2 `memory.max` only restricts host RAM. GPU VRAM must be managed via best-fit allocation on single GPUs and isolated via `CUDA_VISIBLE_DEVICES` / container limits. |
| **Recovery Sequencing** | Concurrent cleanup and requeuing discussed. | Stop $\rightarrow$ release $\rightarrow$ requeue stated. | Strict sequential invariant: **Stop $\rightarrow$ Confirm $\rightarrow$ Release $\rightarrow$ Requeue**. | **Annex A Decision:** Resources must *never* be returned to the pool while a zombie or stalled worker process may still be executing. |

---

## 2. Identified & Resolved Conflicts

### Conflict 1: Preemption vs Non-Preemptive Scheduling
* **Conflict:** Early proposals considered preempting (pausing/killing) running practice jobs when an urgent exam job arrived.
* **Resolution:** Review 3 explicitly prohibits preemption (`What E2 Does NOT Own: Stopping a running job to make room for another`). The system uses non-preemptive admission. Urgent jobs receive Priority 1 (`need_class = 1`), jumping to the front of the queue, but running jobs execute to completion or timeout.

### Conflict 2: Resource Allocation Trust Boundary (E2 vs E3)
* **Conflict:** Could E2 directly allocate resources based on its internal queue snapshot?
* **Resolution:** Strictly resolved. E2's capacity snapshot is purely advisory. E3 is the **sole authoritative owner of capacity**. E2 submits an admission request; E3 re-checks capacity inside a row-locked transaction (`SELECT ... FOR UPDATE`). If E3 rolls back, E2 restores the job to its place in the queue.

### Conflict 3: VRAM Pooling Across GPUs
* **Conflict:** Could a job requesting 24 GB VRAM run across two 16 GB GPUs (e.g. 12 GB on each)?
* **Resolution:** Explicitly disallowed. Non-uniform multi-GPU memory pooling requires complex distributed tensor parallelism frameworks. Each job must fit entirely on a **single physical GPU**.

---

## 3. Open Questions & Implementation Strategy Assumptions

### Assumption 1: Development Environment vs Benchmark Host
* **Documented Benchmark Target:** 32 vCPUs, 128 GB RAM, 2x GPUs with 16 GB VRAM each on Ubuntu 24.04 LTS.
* **Local Development Environment:** Windows development host with potential resource differences.
* **Implementation Strategy:**
  * Configure environment variables (`TOTAL_CPU_MILLI`, `TOTAL_RAM_MIB`, `GPU_COUNT`, `GPU_VRAM_MIB`) so the resource manager initializes with the full benchmark parameters for simulation and testing, while respecting local hardware constraints during execution.
  * Provide dual execution backends in E1:
    1. `DockerBackend` / `CgroupsV2Backend`: For Ubuntu 24.04 production/benchmark environments with real cgroups v2 limits.
    2. `SubprocessSandboxBackend`: Local cross-platform execution harness with process-tree signal termination and memory sampling fallback.

### Assumption 2: Code Compilation & Multi-Language Support
* **Documented Requirements:** Reference Set R1 includes C programs for benchmark problems (e.g. Matrix sum).
* **Strategy:** Support GCC/Clang for C/C++ compilation, and Python 3.12 for scripted workloads. Compilers execute inside the sandbox under strict limits.

### Assumption 3: User Authentication Seeding
* **Strategy:** Provide a database seed script (`scripts/seeds/seed_data.py`) pre-populating standard users across all three roles for demonstration and testing:
  * Student: `01FE24BCS114` / `Student@123`
  * Faculty: `staff_vijayalakshmi` / `Faculty@123`
  * Admin: `admin_team10` / `Admin@123`
