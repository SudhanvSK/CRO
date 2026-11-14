# State Transition Reference & Lifecycle State Machine

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Owner:** Team 10  
**State Diagram:** [State Transition Diagram](file:///d:/computing-resource-orchestrator/docs/diagrams/state_diagram.png)

---

## 1. Formal Job Lifecycle State Model

The job lifecycle is governed by an explicit finite-state machine (FSM). Arbitrary state transitions are strictly forbidden. Every state transition is recorded in the append-only `job_state_history` table with actor, timestamp, and justification.

![State Diagram](file:///d:/computing-resource-orchestrator/docs/diagrams/state_diagram.png)

```
       (START)
          |
          | E2: Request valid, Job ID assigned
          v
      +--------+
      | queued |<----------------------------------------------------+
      +----+---+                                                     |
           |   ^                                                     |
E2: Picked |   | E3: Refused, rolled back                            | E4 then E2:
by policy  |   | (insufficient capacity)                             | Worker lost,
& fits     v   |                                                     | retry_count < 2
      +----+---+                                                     |
      |admitted|                                                     |
      +----+---+                                                     |
           |                                                         |
           | E3: Allocation committed                                |
           v                                                         |
     +-----------+         E1: Cancelled                             |
     | allocated |-------------------------------+                   |
     +-----+-----+         before start          |                   |
           |                                     |                   |
E1: Worker |                                     |                   |
started    v                                     v                   |
     +-----------+         E1: Cancelled   +-----------+             |
     |  running  |------------------------>| cancelled |             |
     +--+-----+--+         while running   +-----+-----+             |
        |     |                                  |                   |
        |     | E1/E4: Limit hit or              | E3: Release       |
    E1: |     | worker lost                      | (if held)         |
  Ended |     v                                  |                   |
 within |  +--------+                            |                   |
 limits |  | failed |                            |                   |
        |  +----+---+                            |                   |
        |       |                                |                   |
        v       v                                v                   |
   +---------+  | E3: Release committed   +----------+               |
   |completed|  +------------------------->| released |---------------+
   +----+----+                             +----+-----+ (if retry_count < 2)
        |                                       |
        +---------------------------------------+ (if normal / max retries)
                           |
                           v
                         (END)
```

---

## 2. Permitted State Transitions Matrix

| From State | To State | Trigger Event | Authoritative Actor / Engine | Invariants & Preconditions | Postconditions & Actions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`START`** | **`queued`** | Workload submission accepted and validated | E2 (`system:e2`) | Request payload valid; limits within bounds. | Job row created in `jobs`; Job ID assigned; placed in FIFO and min-heap. |
| **`queued`** | **`admitted`** | Candidate selected by policy & fits snapshot | E2 (`system:e2`) | Host healthy; candidate fits E3 capacity snapshot. | E2 marks job `admitted`; forwards allocation request to E3. |
| **`queued`** | **`cancelled`** | User/Admin cancels waiting job | E2 / E4 (`user:...` or `admin:...`) | Job currently waiting in queue; holds no resources. | Removed from FIFO list, min-heap, and hash index; job state set to `cancelled` (terminal). |
| **`admitted`** | **`allocated`** | Resource allocation committed by E3 | E3 (`system:e3`) | Row locks held; capacity re-checked; within 90% ceiling. | Resources deducted; `allocations` row created; dispatched to E1. |
| **`admitted`** | **`queued`** | Resource allocation refused (conflict/rollback) | E3 (`system:e3`) | Free capacity taken by concurrent job before locks held. | Transaction rolled back; audit row logged; job keeps original arrival time in queue. |
| **`allocated`** | **`running`** | Sandbox container spawned under limits | E1 (`system:e1`) | Worker process created; cgroups limits applied; PID verified. | Supervisor starts heartbeat emitter; live feed updated. |
| **`allocated`** | **`cancelled`** | Cancelled immediately before worker launch | E1 (`system:e1`) | Job holds allocation but worker has not spawned. | Worker spawn aborted; transition to `cancelled`; release requested from E3. |
| **`running`** | **`completed`** | Process exits 0 within time limit & limits | E1 (`system:e1`) | Workload exited cleanly; verdicts stored for code_eval. | Stop confirmed; release requested from E3; terminal state. |
| **`running`** | **`failed`** | Overrun (TLE/OOM), crash, or worker loss (>6s) | E1 / E4 (`system:e1` / `system:e4`) | Time limit hit, memory limit exceeded, or 3 missed heartbeats. | Processes terminated via SIGTERM/SIGKILL; reason recorded (`timeout`, `oom`, `worker_lost`). |
| **`running`** | **`cancelled`** | Authorized user cancels active job | E1 (`user:...` or `admin:...`) | Cancellation requested by owner or admin. | E1 stops worker processes; verifies zero pids remaining; state set to `cancelled`. |
| **`completed`** | **`released`** | Allocation release committed by E3 | E3 (`system:e3`) | Processes terminated; open allocation row exists. | Capacity returned to `resources`; allocation marked released; audit logged; capacity event emitted to E2. |
| **`failed`** | **`released`** | Allocation release committed by E3 | E3 (`system:e3`) | Stop confirmed by E1; open allocation row exists. | Capacity returned to `resources`; allocation marked released; audit logged; triggers recovery evaluation. |
| **`cancelled`** | **`released`** | Allocation release committed by E3 | E3 (`system:e3`) | Resources were held; stop confirmed by E1. | Capacity returned to `resources`; allocation marked released; audit logged. |
| **`released`** | **`queued`** | Recovery requeue triggered after worker loss | E4 $\rightarrow$ E2 (`system:e4`) | Failure reason was `worker_lost`; `retry_count < 2`. | `retry_count += 1`; re-inserted into E2 queue preserving original `submitted_at`. |
| **`released`** | **`END`** | Final terminal state reached | System | Normal completion, user cancellation, non-retryable failure, or retries exhausted ($\ge 2$). | No further transitions permitted. Lifecycle complete. |

---

## 3. Disallowed Transitions & Database Trigger Protection

Any transition not explicitly listed in Section 2 is an **illegal state transition** and must be rejected with an exception and logged as a violation.

### Prohibited Transitions:
* **`queued` $\rightarrow$ `running` / `allocated`:** Strictly prohibited. Bypasses admission control and transaction safety.
* **`running` $\rightarrow$ `queued`:** Prohibited without passing through `failed`, stop confirmation, and `released`. Resources would be leaked.
* **`completed` / `cancelled` $\rightarrow$ `running`:** Prohibited. Terminal execution states are irreversible.
* **`admitted` $\rightarrow$ `running`:** Prohibited without committed allocation from E3.

### Database Trigger Implementation:
```sql
CREATE OR REPLACE FUNCTION trg_validate_job_state_transition()
RETURNS TRIGGER AS $$
DECLARE
    is_valid BOOLEAN := FALSE;
BEGIN
    -- Permit initial insert into queued
    IF TG_OP = 'INSERT' AND NEW.state = 'queued' THEN
        RETURN NEW;
    END IF;

    -- Evaluate permitted transitions
    IF OLD.state = 'queued' AND NEW.state IN ('admitted', 'cancelled') THEN
        is_valid := TRUE;
    ELSIF OLD.state = 'admitted' AND NEW.state IN ('allocated', 'queued') THEN
        is_valid := TRUE;
    ELSIF OLD.state = 'allocated' AND NEW.state IN ('running', 'cancelled') THEN
        is_valid := TRUE;
    ELSIF OLD.state = 'running' AND NEW.state IN ('completed', 'failed', 'cancelled') THEN
        is_valid := TRUE;
    ELSIF OLD.state IN ('completed', 'failed', 'cancelled') AND NEW.state = 'released' THEN
        is_valid := TRUE;
    ELSIF OLD.state = 'released' AND NEW.state = 'queued' THEN
        -- Only permit requeue if retry_count was incremented
        IF NEW.retry_count > OLD.retry_count AND NEW.retry_count <= 2 THEN
            is_valid := TRUE;
        END IF;
    END IF;

    IF NOT is_valid THEN
        RAISE EXCEPTION 'Illegal job state transition from % to % for job_id %', 
            OLD.state, NEW.state, NEW.job_id;
    END IF;

    -- Automatically log transition to job_state_history
    INSERT INTO job_state_history (job_id, from_state, to_state, actor, reason, at)
    VALUES (NEW.job_id, OLD.state, NEW.state, current_setting('cro.current_actor', true), 'State transition', CURRENT_TIMESTAMP);

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_job_state_transition_guard
BEFORE UPDATE OF state ON jobs
FOR EACH ROW EXECUTE FUNCTION trg_validate_job_state_transition();
```
