# Database Design & Relational Schema (BCNF)

**Project:** Computing Resource Allocation & Utilization Orchestration System  
**Baseline Stage:** Review 3 / Gate 2 Approved Architecture  
**Database Management System:** PostgreSQL 16+  
**Diagram References:** 
- [Hand-Drawn ER Diagram](file:///d:/computing-resource-orchestrator/docs/diagrams/er_diagram_handwritten.jpeg)
- [Final EER Diagram (Chen Notation with Specialization)](file:///d:/computing-resource-orchestrator/docs/diagrams/er_diagram_eer.jpeg)

---

## 1. Engine Table Ownership & Global Architecture

The database schema consists of **15 relational tables** strictly partitioned across the four engines. Per architectural rules (Annex A), no engine may directly perform mutations on tables outside its domain.

```
+-----------------------------------------------------------------------------------------+
|                                    SHARED POSTGRESQL DB                                 |
+----------------------------+----------------------------+-------------------------------+
| E4: Monitoring & Identity  | E2: Workload Scheduling    | E3: Resource Allocation       |
| - users                    | - jobs                     | - resources                   |
| - login_sessions           | - workload_types           | - allocations                 |
| - job_state_history        | - lab_sessions             | - allocation_items            |
| - worker_liveness          |                            | - allocation_audit            |
+----------------------------+----------------------------+-------------------------------+
|                            E1: Process Execution & Control                              |
|                            - attempts                                                   |
|                            - problems                                                   |
|                            - test_cases                                                 |
|                            - test_results                                               |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Table Specifications & Column Definitions

### 2.1 E4 Tables: Monitoring, Users & Sessions

#### `users`
Represents platform accounts (Students, Faculty, System Administrators).
```sql
CREATE TABLE users (
    user_id VARCHAR(64) PRIMARY KEY,              -- e.g. '01FE24BCS114' or 'staff_vijayalakshmi'
    role VARCHAR(16) NOT NULL CHECK (role IN ('student', 'faculty', 'admin')),
    full_name VARCHAR(128) NOT NULL,
    email VARCHAR(128) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,          -- Salted bcrypt hash
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);
```

#### `login_sessions`
Active user authentication sessions.
```sql
CREATE TABLE login_sessions (
    token_hash VARCHAR(64) PRIMARY KEY,           -- SHA-256 of session bearer token
    user_id VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX idx_login_sessions_user ON login_sessions (user_id);
```

#### `job_state_history`
Append-only immutable audit trail of every job state transition.
```sql
CREATE TABLE job_state_history (
    event_id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL,                       -- Logical reference to jobs(job_id)
    from_state VARCHAR(20) NOT NULL,
    to_state VARCHAR(20) NOT NULL,
    reason VARCHAR(255),
    actor VARCHAR(64) NOT NULL,                   -- e.g. 'system:e2', 'system:e3', 'user:01FE...'
    at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX idx_job_state_history_job ON job_state_history (job_id, at ASC);
```

#### `worker_liveness`
Ephemeral heartbeat tracking for active execution attempts.
```sql
CREATE TABLE worker_liveness (
    attempt_id BIGINT PRIMARY KEY,                -- Foreign key to attempts(attempt_id)
    job_id BIGINT NOT NULL,
    last_beat_at TIMESTAMP WITH TIME ZONE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'alive' CHECK (status IN ('alive', 'lost', 'terminated'))
);
CREATE INDEX idx_worker_liveness_status ON worker_liveness (status, last_beat_at);
```

---

### 2.2 E2 Tables: Workload Intake & Scheduling

#### `workload_types`
Metadata and operational constraints for the 5 supported workload categories.
```sql
CREATE TABLE workload_types (
    type_code VARCHAR(32) PRIMARY KEY,            -- 'code_eval', 'cpu_intensive', 'memory_intensive', 'gpu_intensive', 'mixed'
    name VARCHAR(64) NOT NULL,
    default_need_class INTEGER NOT NULL CHECK (default_need_class BETWEEN 1 AND 5),
    max_time_limit_s INTEGER NOT NULL CHECK (max_time_limit_s > 0),
    max_cpu_milli INTEGER NOT NULL CHECK (max_cpu_milli > 0),
    max_ram_mib INTEGER NOT NULL CHECK (max_ram_mib > 0),
    max_vram_mib INTEGER NOT NULL CHECK (max_vram_mib >= 0)
);
```

#### `lab_sessions`
Faculty-managed lab slots and examinations determining need class priority.
```sql
CREATE TABLE lab_sessions (
    lab_session_id BIGSERIAL PRIMARY KEY,
    faculty_id VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    title VARCHAR(128) NOT NULL,
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('exam', 'lab')),
    opens_at TIMESTAMP WITH TIME ZONE NOT NULL,
    closes_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT chk_session_window CHECK (closes_at > opens_at)
);
CREATE INDEX idx_lab_sessions_window ON lab_sessions (opens_at, closes_at);
```

#### `jobs`
Core workload record submitted by users.
```sql
CREATE TABLE jobs (
    job_id BIGSERIAL PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    type_code VARCHAR(32) NOT NULL REFERENCES workload_types(type_code) ON DELETE RESTRICT,
    lab_session_id BIGINT REFERENCES lab_sessions(lab_session_id) ON DELETE RESTRICT,
    problem_id BIGINT,                            -- Optional reference to problems(problem_id) for code_eval
    cpu_milli INTEGER NOT NULL CHECK (cpu_milli > 0),
    ram_mib INTEGER NOT NULL CHECK (ram_mib > 0),
    vram_mib INTEGER NOT NULL DEFAULT 0 CHECK (vram_mib >= 0),
    time_limit_s INTEGER NOT NULL CHECK (time_limit_s > 0),
    payload_path VARCHAR(255) NOT NULL,           -- Relative path in job file store
    need_class INTEGER NOT NULL CHECK (need_class BETWEEN 1 AND 5),
    state VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (
        state IN ('queued', 'admitted', 'allocated', 'running', 'completed', 'failed', 'cancelled', 'released')
    ),
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 2),
    submitted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX idx_jobs_queue_order ON jobs (need_class ASC, submitted_at ASC, job_id ASC) WHERE state = 'queued';
CREATE INDEX idx_jobs_user ON jobs (user_id, submitted_at DESC);
```

---

### 2.3 E3 Tables: Transaction-Safe Resource Allocation

#### `resources`
The authoritative capacity record for all system compute resources.
```sql
CREATE TABLE resources (
    resource_id INTEGER PRIMARY KEY,              -- Sequential integer: 1=CPU, 2=RAM, 3=GPU_0, 4=GPU_1
    kind VARCHAR(16) NOT NULL CHECK (kind IN ('cpu', 'ram', 'vram')),
    gpu_index INTEGER,                            -- NULL for CPU/RAM; 0, 1, ... for GPUs
    total INTEGER NOT NULL CHECK (total > 0),
    reserved INTEGER NOT NULL CHECK (reserved >= 0),
    allocated INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT chk_resource_gpu_index CHECK (
        (kind = 'vram' AND gpu_index IS NOT NULL) OR
        (kind IN ('cpu', 'ram') AND gpu_index IS NULL)
    ),
    CONSTRAINT chk_resource_alloc_bounds CHECK (
        allocated >= 0 AND allocated <= (total - reserved)
    ),
    CONSTRAINT chk_host_reserve_ratio CHECK (
        reserved >= CEIL(total * 0.10)            -- Strict 10% reserve rule
    )
);
```

#### `allocations`
Allocation record tracking open and released commitments for jobs.
```sql
CREATE TABLE allocations (
    allocation_id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL REFERENCES jobs(job_id) ON DELETE RESTRICT,
    status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'released')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    released_at TIMESTAMP WITH TIME ZONE
);
-- Enforces at most one OPEN allocation per job:
CREATE UNIQUE INDEX idx_allocations_open_job ON allocations (job_id) WHERE status = 'open';
```

#### `allocation_items`
Detailed line-items mapping an allocation to specific resource rows.
```sql
CREATE TABLE allocation_items (
    allocation_id BIGINT NOT NULL REFERENCES allocations(allocation_id) ON DELETE RESTRICT,
    resource_id INTEGER NOT NULL REFERENCES resources(resource_id) ON DELETE RESTRICT,
    amount INTEGER NOT NULL CHECK (amount > 0),
    PRIMARY KEY (allocation_id, resource_id)
);
```

#### `allocation_audit`
Append-only immutable audit trail for every allocation transaction.
```sql
CREATE TABLE allocation_audit (
    audit_id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL REFERENCES jobs(job_id) ON DELETE RESTRICT,
    allocation_id BIGINT REFERENCES allocations(allocation_id) ON DELETE RESTRICT,
    action VARCHAR(16) NOT NULL CHECK (action IN ('allocate', 'refuse', 'release')),
    outcome VARCHAR(32) NOT NULL,                 -- 'COMMITTED', 'REFUSED_INSUFFICIENT_CAPACITY', 'ALREADY_RELEASED'
    at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE INDEX idx_allocation_audit_job ON allocation_audit (job_id, at ASC);
```

---

### 2.4 E1 Tables: Process Execution & Code Evaluation

#### `problems`
Code evaluation problems authored by faculty.
```sql
CREATE TABLE problems (
    problem_id BIGSERIAL PRIMARY KEY,
    created_by VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    title VARCHAR(128) NOT NULL,
    description TEXT NOT NULL,
    time_limit_ms INTEGER NOT NULL CHECK (time_limit_ms > 0),
    memory_limit_mib INTEGER NOT NULL CHECK (memory_limit_mib > 0),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL
);
```

#### `test_cases`
Hidden reference inputs and outputs for problem verification.
```sql
CREATE TABLE test_cases (
    problem_id BIGINT NOT NULL REFERENCES problems(problem_id) ON DELETE RESTRICT,
    case_no INTEGER NOT NULL CHECK (case_no > 0),
    input_path VARCHAR(255) NOT NULL,             -- Path to input file in file store
    expected_path VARCHAR(255) NOT NULL,          -- Path to reference expected output
    is_sample BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (problem_id, case_no)
);
```

#### `attempts`
Execution attempts associated with a job (up to 3 attempts: attempt 1, retry 1, retry 2).
```sql
CREATE TABLE attempts (
    attempt_id BIGSERIAL PRIMARY KEY,
    job_id BIGINT NOT NULL REFERENCES jobs(job_id) ON DELETE RESTRICT,
    attempt_no INTEGER NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
    sandbox_name VARCHAR(64) NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ended_at TIMESTAMP WITH TIME ZONE,
    end_reason VARCHAR(32),                       -- 'completed', 'timeout', 'memory_limit', 'worker_lost', 'cancelled', 'error'
    verdict VARCHAR(32),                          -- 'Accepted', 'Wrong Answer', 'Compilation Error', 'Runtime Error', etc.
    stdout_path VARCHAR(255),
    stderr_path VARCHAR(255),
    CONSTRAINT uq_job_attempt_no UNIQUE (job_id, attempt_no)
);
-- Enforces at most one OPEN attempt per job:
CREATE UNIQUE INDEX idx_attempts_open_job ON attempts (job_id) WHERE ended_at IS NULL;
```

#### `test_results`
Per-test-case execution verdicts for a code-evaluation attempt.
```sql
CREATE TABLE test_results (
    attempt_id BIGINT NOT NULL REFERENCES attempts(attempt_id) ON DELETE RESTRICT,
    case_no INTEGER NOT NULL CHECK (case_no > 0),
    verdict VARCHAR(32) NOT NULL CHECK (
        verdict IN ('Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Memory Limit Exceeded', 'Runtime Error')
    ),
    time_ms INTEGER NOT NULL CHECK (time_ms >= 0),
    memory_kib INTEGER NOT NULL CHECK (memory_kib >= 0),
    PRIMARY KEY (attempt_id, case_no)
);
```

---

## 3. Formal Normalization Proof (UNF to BCNF)

Per Gate 2 design requirements (Section 4.15), all 15 tables are normalized through standard relational normal forms:

| Stage | Characteristic / Flaw | Transformation Applied | Schema Impact |
| :--- | :--- | :--- | :--- |
| **UNF** | Single flat job record with repeated groups (state changes, resource list, test verdicts) and composite resource string `"1 vCPU, 512 MB"`. | Starting unnormalized structure. | Massive redundancy, update anomalies, inability to lock resources. |
| **1NF** | Eliminate repeating groups and multivalued attributes; ensure atomic scalar values in every column. | Split resource requirements into separate integer columns (`cpu_milli`, `ram_mib`, `vram_mib`); extracted state history, test results, and allocation items into dedicated tables. | All attributes atomic; introduced `job_state_history`, `allocation_items`, `test_results`. |
| **2NF** | Eliminate partial key dependencies in tables with composite primary keys. | In `resources`, resource properties (`kind`, `total`, `reserved`) depend on `resource_id`, not on allocation. In `test_cases`, expected outputs depend on `(problem_id, case_no)`, not on execution attempt. Separated tables. | No non-prime attribute depends on a proper subset of any candidate key. |
| **3NF** | Eliminate transitive dependencies where non-prime attributes depend on other non-prime attributes ($X \rightarrow Y \rightarrow Z$). | `user_name` and `role` depend on `user_id`, not `job_id` (extracted `users`); `default_need_class` depends on `type_code` (extracted `workload_types`); session timing depends on `lab_session_id` (extracted `lab_sessions`). | Every non-prime attribute is directly and non-transitively dependent on the primary key. |
| **BCNF** | Verify that for every functional dependency $X \rightarrow Y$, $X$ is a superkey. | Checked all 15 tables. In every relation, determinants are primary keys or candidate keys (e.g. `users.email`, `jobs.job_id`, `(allocation_id, resource_id)`). | **All 15 tables achieve Boyce-Codd Normal Form (BCNF).** |

### Conscious Design Choice (Preserved with Justification):
1. **`resources.allocated`**: While logically computable via `SUM(allocation_items.amount)`, maintaining `allocated` as a stored column on `resources` allows instantaneous row locking and condition verification (`SELECT ... FOR UPDATE WHERE allocated + need <= total - reserved`) without performing expensive table aggregates on every admission cycle.
2. **`jobs.need_class`**: Fixed at job intake so subsequent modifications to or expiration of a lab session do not retroactively alter queue priority.

---

## 4. Integrity Reconciliation Queries

To ensure zero drift or leaks (NFR-05, NFR-06, NFR-07), the system utilizes the following periodic reconciliation query:

```sql
-- Invariant Check: Assert that stored allocated amounts match the sum of open allocations
SELECT 
    r.resource_id,
    r.kind,
    r.allocated AS stored_allocated,
    COALESCE(SUM(ai.amount), 0) AS calculated_allocated,
    (r.allocated - COALESCE(SUM(ai.amount), 0)) AS drift
FROM resources r
LEFT JOIN allocation_items ai ON r.resource_id = ai.resource_id
LEFT JOIN allocations a ON ai.allocation_id = a.allocation_id AND a.status = 'open'
GROUP BY r.resource_id, r.kind, r.allocated
HAVING r.allocated <> COALESCE(SUM(ai.amount), 0);
-- Result must be exactly ZERO rows.
```
