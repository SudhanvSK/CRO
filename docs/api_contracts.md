# API Contracts & Inter-Engine Protocols

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  
**Wireframe Reference:** [Wireframes (Login, Submit, Jobs, Live Monitor)](file:///d:/computing-resource-orchestrator/docs/diagrams/wireframes.png)

---

## 1. External REST APIs (FastAPI)

All requests and responses use JSON. Authenticated routes require an HTTP header:  
`Authorization: Bearer <session_token>`

### 1.1 Authentication & User Management (E4)

#### `POST /api/auth/login`
Authenticates a user and returns a session token and role.
* **Request:**
  ```json
  {
    "user_id": "01FE24BCS114",
    "password": "SecurePassword123"
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsIn...",
    "user_id": "01FE24BCS114",
    "role": "student",
    "full_name": "Sudhanv Kulkarni",
    "expires_at": "2026-11-15T09:20:00Z"
  }
  ```
* **Error Response (401 Unauthorized):**
  ```json
  {
    "detail": "Invalid user ID or password"
  }
  ```

#### `GET /api/auth/me`
Retrieves the profile and role of the currently authenticated session.
* **Success Response (200 OK):**
  ```json
  {
    "user_id": "01FE24BCS114",
    "role": "student",
    "full_name": "Sudhanv Kulkarni",
    "email": "sudhanv@kletech.ac.in"
  }
  ```

---

### 1.2 Workload Management & Submission (E4 $\rightarrow$ E2)

#### `POST /api/jobs`
Submits a new workload request.
* **Permissions:** Student, Faculty, Admin.
* **Request:**
  ```json
  {
    "workload_type": "code_eval",
    "problem_id": 12,
    "lab_session_id": 7,
    "cpu_milli": 1000,
    "ram_mib": 512,
    "vram_mib": 0,
    "time_limit_s": 5,
    "source_code": "#include <stdio.h>\nint main() { printf(\"Hello World\\n\"); return 0; }"
  }
  ```
* **Success Response (201 Created):**
  ```json
  {
    "job_id": 1042,
    "state": "queued",
    "need_class": 1,
    "submitted_at": "2026-11-14T21:30:00Z"
  }
  ```
* **Error Response (400 Bad Request):**
  ```json
  {
    "field": "ram_mib",
    "error": "RAM request 200000 MiB exceeds maximum allocatable capacity of 117964 MiB"
  }
  ```

#### `GET /api/jobs`
Queries jobs with optional filters.
* **Query Parameters:**
  * `owner=me` (default for students; students can only view own jobs)
  * `state`: Filter by state (`queued`, `running`, `completed`, `failed`, `cancelled`, etc.)
  * `limit`: Integer (default 50)
  * `offset`: Integer (default 0)
* **Success Response (200 OK):**
  ```json
  {
    "total": 1,
    "jobs": [
      {
        "job_id": 1042,
        "type_code": "code_eval",
        "user_id": "01FE24BCS114",
        "state": "running",
        "need_class": 1,
        "cpu_milli": 1000,
        "ram_mib": 512,
        "vram_mib": 0,
        "time_limit_s": 5,
        "submitted_at": "2026-11-14T21:30:00Z",
        "verdict": null
      }
    ]
  }
  ```

#### `GET /api/jobs/{id}`
Returns complete details of a specific job, including state transition history, execution attempts, logs, and test results.
* **Permissions:** Owner of job, or Faculty/Admin.
* **Success Response (200 OK):**
  ```json
  {
    "job_id": 1042,
    "user_id": "01FE24BCS114",
    "type_code": "code_eval",
    "state": "completed",
    "need_class": 1,
    "resources": {
      "cpu_milli": 1000,
      "ram_mib": 512,
      "vram_mib": 0
    },
    "history": [
      { "from_state": "START", "to_state": "queued", "actor": "system:e2", "at": "2026-11-14T21:30:00Z" },
      { "from_state": "queued", "to_state": "admitted", "actor": "system:e2", "at": "2026-11-14T21:30:01Z" },
      { "from_state": "admitted", "to_state": "allocated", "actor": "system:e3", "at": "2026-11-14T21:30:01Z" },
      { "from_state": "allocated", "to_state": "running", "actor": "system:e1", "at": "2026-11-14T21:30:02Z" },
      { "from_state": "running", "to_state": "completed", "actor": "system:e1", "at": "2026-11-14T21:30:04Z" },
      { "from_state": "completed", "to_state": "released", "actor": "system:e3", "at": "2026-11-14T21:30:04Z" }
    ],
    "attempts": [
      {
        "attempt_no": 1,
        "verdict": "Accepted",
        "end_reason": "completed",
        "test_results": [
          { "case_no": 1, "verdict": "Accepted", "time_ms": 12, "memory_kib": 4096 },
          { "case_no": 2, "verdict": "Accepted", "time_ms": 15, "memory_kib": 4120 }
        ]
      }
    ]
  }
  ```

#### `POST /api/jobs/{id}/cancel`
Requests cancellation of a job.
* **Permissions:** Owner of job, or Administrator.
* **Success Response (202 Accepted):**
  ```json
  {
    "job_id": 1042,
    "status": "cancelling",
    "message": "Cancellation request initiated"
  }
  ```
* **Conflict Response (409 Conflict):**
  ```json
  {
    "detail": "Job is already in a terminal state (completed)"
  }
  ```

---

### 1.3 Telemetry & Administration (E4, E3, E2)

#### `GET /api/resources`
Provides authoritative capacity and utilization breakdown for CPU, RAM, and each physical GPU.
* **Success Response (200 OK):**
  ```json
  {
    "resources": [
      { "resource_id": 1, "kind": "cpu", "gpu_index": null, "total": 32000, "reserved": 3200, "allocated": 7000, "free": 21800 },
      { "resource_id": 2, "kind": "ram", "gpu_index": null, "total": 131072, "reserved": 13108, "allocated": 44000, "free": 73964 },
      { "resource_id": 3, "kind": "vram", "gpu_index": 0, "total": 16384, "reserved": 1639, "allocated": 4096, "free": 10649 },
      { "resource_id": 4, "kind": "vram", "gpu_index": 1, "total": 16384, "reserved": 1639, "allocated": 0, "free": 14745 }
    ]
  }
  ```

#### `GET /api/queue`
Retrieves current queue state, active policy, and pending count.
* **Success Response (200 OK):**
  ```json
  {
    "active_policy": "need_based_priority",
    "admission_paused": false,
    "queue_length": 3,
    "items": [
      { "job_id": 1045, "need_class": 1, "submitted_at": "2026-11-14T21:31:00Z", "user_id": "01FE24BCS005" },
      { "job_id": 1046, "need_class": 2, "submitted_at": "2026-11-14T21:31:02Z", "user_id": "01FE24BCS034" },
      { "job_id": 1044, "need_class": 3, "submitted_at": "2026-11-14T21:30:15Z", "user_id": "01FE24BCS120" }
    ]
  }
  ```

#### `PUT /api/admin/policy`
Switches the active scheduling policy.
* **Permissions:** Administrator only.
* **Request:**
  ```json
  {
    "policy": "fcfs"
  }
  ```
* **Success Response (200 OK):**
  ```json
  {
    "active_policy": "fcfs",
    "updated_by": "staff_admin"
  }
  ```

#### `POST /api/admin/admission/pause` & `POST /api/admin/admission/resume`
Manually pauses or resumes job admission.
* **Permissions:** Administrator only.
* **Success Response (200 OK):**
  ```json
  {
    "admission_paused": true,
    "reason": "Host memory maintenance"
  }
  ```

---

## 2. Real-Time WebSocket API (`/ws/events`)

* **Endpoint:** `ws://localhost:8000/ws/events?token=<session_token>`
* **Update Latency Guarantee:** $\le 2\text{ seconds}$ from database transaction commit.

### Broadcast Event Schemas:

#### Event 1: `job_state`
Pushed whenever a job transitions between states.
```json
{
  "event_type": "job_state",
  "data": {
    "job_id": 1042,
    "user_id": "01FE24BCS114",
    "from_state": "running",
    "to_state": "completed",
    "reason": "Execution completed normally",
    "verdict": "Accepted 10/10",
    "at": "2026-11-14T21:30:04Z"
  }
}
```

#### Event 2: `capacity`
Pushed whenever resource allocations or releases commit.
```json
{
  "event_type": "capacity",
  "data": {
    "cpu": { "total": 32000, "reserved": 3200, "allocated": 7000, "free": 21800 },
    "ram": { "total": 131072, "reserved": 13108, "allocated": 44000, "free": 73964 },
    "gpus": [
      { "gpu_index": 0, "total": 16384, "reserved": 1639, "allocated": 4096, "free": 10649 },
      { "gpu_index": 1, "total": 16384, "reserved": 1639, "allocated": 0, "free": 14745 }
    ]
  }
}
```

#### Event 3: `recovery_event`
Pushed when a worker failure and recovery workflow occurs.
```json
{
  "event_type": "recovery_event",
  "data": {
    "job_id": 1042,
    "attempt_id": 1,
    "action": "requeued",
    "retry_count": 1,
    "reason": "Worker heartbeat lost after 6.0s"
  }
}
```

---

## 3. Internal Engine-to-Engine Typed Interfaces (Python DTOs)

Communication between modules is defined using Python type annotations and Pydantic DTOs:

```python
from pydantic import BaseModel
from typing import Optional, List, Dict
from enum import Enum
from datetime import datetime

class ResourceVector(BaseModel):
    cpu_milli: int
    ram_mib: int
    vram_mib: int

class CapacitySnapshot(BaseModel):
    free_cpu_milli: int
    free_ram_mib: int
    free_vram_per_gpu: Dict[int, int]  # gpu_index -> free_mib

class AllocationOutcome(str, Enum):
    COMMITTED = "COMMITTED"
    REFUSED = "REFUSED"

class AllocationResult(BaseModel):
    outcome: AllocationOutcome
    allocation_id: Optional[int] = None
    gpu_index: Optional[int] = None
    reason: Optional[str] = None

class ReleaseOutcome(str, Enum):
    RELEASED = "RELEASED"
    ALREADY_RELEASED = "ALREADY_RELEASED"

# E3 Interface (Authoritative Resource Allocation)
class ResourceAllocationEngineInterface:
    def snapshot(self) -> CapacitySnapshot: ...
    def allocate(self, job_id: int, vector: ResourceVector) -> AllocationResult: ...
    def release(self, job_id: int) -> ReleaseOutcome: ...

# E2 Interface (Workload Scheduling)
class WorkloadSchedulingEngineInterface:
    def submit(self, user_id: str, request_data: dict) -> int: ...
    def requeue(self, job_id: int) -> bool: ...
    def cancel_queued(self, job_id: int) -> bool: ...
    def set_admission_pause(self, paused: bool, reason: str) -> None: ...
    def on_capacity_changed(self) -> None: ...

# E1 Interface (Process Execution & Control)
class ExecutionLimits(BaseModel):
    cpu_milli: int
    ram_mib: int
    gpu_index: Optional[int]
    time_limit_s: int

class ProcessExecutionEngineInterface:
    def dispatch(self, job_id: int, allocation_id: int, limits: ExecutionLimits, payload_path: str) -> int: ...
    def stop_and_confirm(self, job_id: int) -> bool: ...

# E4 Interface (Job Monitoring & Recovery)
class JobMonitoringEngineInterface:
    def report_heartbeat(self, attempt_id: int, timestamp: datetime) -> None: ...
    def report_state_transition(self, job_id: int, to_state: str, actor: str, reason: str) -> None: ...
    def trigger_recovery(self, attempt_id: int) -> None: ...
```
