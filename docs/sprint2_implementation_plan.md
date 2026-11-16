# Sprint 2 Implementation Plan & Engineering Roadmap

**Project Name:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team Number:** 10  
**Theme:** Theme 11 – Concurrent Resource Orchestration & Transaction-Safe Monitoring  
**Target Milestone:** Gate 3 / Review 4 (Sprint 2 Submission)  
**Focus:** Broader Engine Implementation & Mandatory Partial Testing (Weeks 10–13)  

---

## 1. Sprint 2 Scope & Objectives

Sprint 2 transitions the system from basic unit-level models and single-host scripts into a demonstrable, multi-client computing resource orchestration platform. In accordance with the Sprint 2 Student Handbook:
1. **Engine-Wise Increments:** Each of the four engines (E1, E2, E3, E4) has its core mandatory responsibility runnable, demonstrable, and partially tested.
2. **Real Server-Client Demonstration:** The central server laptop discovers and manages its actual hardware resources, coordinating simultaneous requests from multiple remote and simulated client laptops over LAN/Wi-Fi.
3. **Glassmorphism & Tactile Depth UI:** Complete redesign with frosted glass surfaces, soft depth, professional typography, and a functional Light/Dark theme switch.
4. **Honest Evidence Register:** Complete tracking in `docs/sprint2/Sprint2_Evidence_Draft.md` covering all 16 evidence sections.

---

## 2. Work Breakdown Structure by Stage

```
+-----------------------------------------------------------------------------------+
| Stage 0: Baseline Audit & Documentation (Completed)                               |
| - Verify 15 BCNF tables, 4 engines, RTM, business rules, baseline docs            |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 1: Server/Client Network Architecture & Real Hardware Detection             |
| - Implement `app.core.hardware` (dynamic CPU, RAM, GPU detection via OS APIs)      |
| - Create Server/Client configuration endpoints (`/api/system/info`)                |
| - Create CLI Multi-Client Simulator (`scripts/client_simulator.py`)               |
| - Author multi-laptop and single-laptop setup guides (`docs/*.md`)                 |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 2: E3 Transaction-Safe Resource Allocation Engine Enhancements              |
| - Dynamic hardware capacity initialization (preserves 10% reserve)                |
| - Best-fit GPU selection with non-splitting rule verified                         |
| - Strict ascending row locking (`SELECT ... FOR UPDATE`)                          |
| - Idempotent release and audit trails                                             |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 3: E4 Job Monitoring & Recovery Engine Enhancements                         |
| - Role-based authorization & secure session tokens                                |
| - Append-only state transitions across all 9 states                               |
| - 2.0s worker heartbeat receiver + 1.0s liveness sweep                            |
| - 4-step recovery protocol (detect 6s loss -> stop -> release -> requeue)         |
| - Host health monitor & admission pause/resume                                    |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 4: E2 Workload Scheduling Engine Enhancements                               |
| - Dual queue structures (FIFO deque + Min-Heap with lazy deletion)                |
| - Need-class derivation (Class 1 Exam to Class 5 Background)                      |
| - FCFS vs. Priority-by-Need policy toggling                                       |
| - 60s Starvation Guard (BR-10) enforcement                                        |
| - 500ms admission cycle with advisory capacity snapshot                           |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 5: E1 Process Execution & Control Engine Enhancements                       |
| - Server-side execution under controlled limits                                   |
| - Sandbox runner (Docker/cgroups v2 on Linux; native Win32 API tree kill on dev)  |
| - Multi-testcase code evaluation with isolated verdicts (AC, WA, TLE, RE, CE)     |
| - Complete process-tree termination before resource release                       |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 6: Client-Server Demonstration Slice                                        |
| - End-to-end integration: Client request -> E4 Auth -> E2 Queue -> E3 Allocate ->  |
|   E1 Execute on Server -> E4 Monitor -> E3 Release -> WebSocket Broadcast        |
| - Multi-client contention demonstration (Client A, B, C sharing server pool)      |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 7: Glassmorphism & Tactile Depth Frontend Redesign                          |
| - Design system: tokens, typography (Space Grotesk, Inter, JetBrains Mono)        |
| - Working Light / Dark theme switch with localStorage persistence                 |
| - Dedicated technical views for E1, E2, E3, E4                                    |
| - Client Mode vs. Server Mode interface toggle & connection indicator             |
| - Real-time allocation visualizer and event timeline                              |
+-----------------------------------------------------------------------------------+
                                          |
+-----------------------------------------v-----------------------------------------+
| Stage 8: Sprint 2 Workbook & Evidence Assembly                                    |
| - Populate 16 numbered evidence sections in `docs/sprint2/Sprint2_Evidence_Draft.md` |
| - Map all 15 Functional Requirements and tests                                    |
| - Prepare VS Code terminal runbook for demonstration and grading                  |
+-----------------------------------------------------------------------------------+
```
