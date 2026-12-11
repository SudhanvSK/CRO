export type Role = 'student' | 'faculty' | 'admin';

export interface User {
  user_id: string;
  role: Role;
  full_name: string;
  email: string;
}

export interface AuthSession {
  token: string;
  user: User;
  expires_at: string;
}

export type JobState =
  | 'START'
  | 'queued'
  | 'admitted'
  | 'allocated'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'released';

export interface JobSummary {
  job_id: number;
  type_code: string;
  user_id: string;
  state: JobState;
  need_class: number;
  cpu_milli: number;
  ram_mib: number;
  vram_mib: number;
  time_limit_s: number;
  submitted_at: string;
  verdict?: string | null;
  client_ip?: string | null;
  problem_id?: number | null;
  lab_session_id?: number | null;
}

export interface StateHistoryItem {
  from_state: string;
  to_state: string;
  actor: string;
  reason?: string | null;
  at: string;
}

export interface TestCaseResult {
  case_no: number;
  verdict: string;
  time_ms: number;
  memory_kib: number;
}

export interface AttemptDetail {
  attempt_no: number;
  started_at: string;
  ended_at?: string | null;
  verdict?: string | null;
  end_reason?: string | null;
  stdout?: string | null;
  stderr?: string | null;
  test_results: TestCaseResult[];
}

export interface JobDetail {
  job_id: number;
  user_id: string;
  type_code: string;
  state: JobState;
  need_class: number;
  retry_count: number;
  client_ip?: string | null;
  lab_session_id?: number | null;
  resources: {
    cpu_milli: number;
    ram_mib: number;
    vram_mib: number;
  };
  submitted_at: string;
  history: StateHistoryItem[];
  attempts: AttemptDetail[];
  source_code?: string | null;
  custom_input?: string | null;
  language?: string | null;
}

export interface ResourcePool {
  resource_id: number;
  kind: 'cpu' | 'ram' | 'vram';
  gpu_index?: number | null;
  total: number;
  reserved: number;
  allocated: number;
  free: number;
}

export interface QueueItem {
  job_id: number;
  user_id: string;
  need_class: number;
  cpu_milli: number;
  ram_mib: number;
  vram_mib: number;
  time_limit_s: number;
  submitted_at: string;
}

export interface QueueStatus {
  active_policy: string;
  admission_paused: boolean;
  queue_length: number;
  items: QueueItem[];
}

export interface ProblemSummary {
  problem_id: number;
  created_by: string;
  title: string;
  description: string;
  time_limit_ms: number;
  memory_limit_mib: number;
  created_at: string;
}

export interface TestCaseView {
  case_no: number;
  is_sample: boolean;
  sample_input?: string | null;
  sample_output?: string | null;
}

export interface ProblemDetail extends ProblemSummary {
  test_cases: TestCaseView[];
}

export interface LabSessionItem {
  lab_session_id: number;
  faculty_id: string;
  title: string;
  kind: 'exam' | 'lab';
  opens_at: string;
  closes_at: string;
  is_active: boolean;
  cpu_milli?: number;
  ram_mib?: number;
}

export interface ActiveLabSessionAllocation {
  lab_session_id: number;
  title: string;
  kind: string;
  cpu_milli: number;
  ram_mib: number;
}

export interface ResourcesResponseData {
  resources: ResourcePool[];
  active_lab_sessions?: ActiveLabSessionAllocation[];
  session_allocated_cpu?: number;
  session_allocated_ram?: number;
}

export interface WebSocketEvent<T = any> {
  event_type: 'job_state' | 'capacity' | 'recovery_event';
  data: T;
  broadcast_at: string;
}

export interface CapacityTelemetry {
  cpu: { total: number; reserved: number; allocated: number; free: number };
  ram: { total: number; reserved: number; allocated: number; free: number };
  gpus: Array<{ gpu_index: number; total: number; reserved: number; allocated: number; free: number }>;
}

export interface RecoveryEventData {
  job_id: number;
  attempt_id: number;
  action: string;
  retry_count: number;
  reason: string;
}
