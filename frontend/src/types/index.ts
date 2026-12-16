export type Role = 'student' | 'faculty' | 'admin';

export interface User {
  user_id: string;
  role: Role;
  full_name: string;
  email: string;
  faculty_id?: string | null;
  mobile_number?: string | null;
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
  is_sample?: boolean;
  verdict: string;
  time_ms: number;
  memory_kib: number;
  input_data?: string | null;
  expected_output?: string | null;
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
  private_cases_locked?: boolean;
  private_cases_unlock_at?: string | null;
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
  public_cases_locked?: boolean;
  public_cases_unlock_at?: string | null;
  private_cases_locked?: boolean;
  private_cases_unlock_at?: string | null;
  test_cases: TestCaseView[];
}

export interface FacultyOption {
  user_id: string;
  full_name: string;
  email: string;
}

export interface SendOtpResponse {
  sent: boolean;
  mobile_number: string;
  expires_in_seconds: number;
  delivery_mode: string;
  preview_otp?: string | null;
  message: string;
}

export interface UserRosterItem {
  user_id: string;
  role: string;
  full_name: string;
  email: string;
  mobile_number?: string | null;
  mobile_verified?: boolean;
  faculty_id?: string | null;
  faculty_name?: string | null;
  mapped_faculty_ids?: string[];
  mapped_faculty_names?: string[];
  created_at: string;
  job_count: number;
}

export interface AssignedProblemBrief {
  problem_id: number;
  title: string;
  time_limit_ms: number;
  memory_limit_mib: number;
  problem_order: number;
  max_score: number;
}

export interface StudentEvalBrief {
  eval_id: number;
  status: 'in_progress' | 'submitted' | 'auto_submitted' | 'disqualified';
  started_at: string;
  submitted_at?: string | null;
  tab_switch_strikes: number;
  total_score: number;
  problems_solved: number;
}

export interface LabSessionItem {
  lab_session_id: number;
  faculty_id: string;
  faculty_name?: string | null;
  title: string;
  kind: 'exam' | 'lab';
  opens_at: string;
  closes_at: string;
  is_active: boolean;
  status_label?: 'ACTIVE' | 'UPCOMING' | 'COMPLETED';
  cpu_milli?: number;
  ram_mib?: number;
  vram_mib?: number;
  per_job_cpu_milli?: number;
  per_job_ram_mib?: number;
  per_job_vram_mib?: number;
  max_tab_switches?: number;
  target_scope?: 'all_mapped' | 'selected';
  allow_public_cases_after_end?: boolean;
  description?: string | null;
  problem_ids?: number[];
  assigned_problems?: AssignedProblemBrief[];
  student_ids?: string[];
  participant_count?: number;
  submission_count?: number;
  server_now?: string;
  student_eval?: StudentEvalBrief | null;
}

export interface EvaluationStartProblem {
  problem_id: number;
  display_number?: number;
  title: string;
  description: string;
  time_limit_ms: number;
  memory_limit_mib: number;
  problem_order: number;
  max_score: number;
  public_cases_locked: boolean;
  public_cases_unlock_at?: string | null;
  private_cases_locked?: boolean;
  private_cases_unlock_at?: string | null;
  test_cases: TestCaseView[];
  latest_verdict?: string | null;
  latest_job_id?: number | null;
}

export interface EvaluationStartResponse {
  session: LabSessionItem;
  eval: {
    eval_id?: number | null;
    status: string;
    locked: boolean;
    suspended_until?: string | null;
    is_disqualified_active?: boolean;
    started_at: string;
    submitted_at?: string | null;
    tab_switch_strikes: number;
    max_tab_switches: number;
    total_score: number;
    problems_solved: number;
    strike_logs: Array<{ strike: number; timestamp: string; timestamp_ist: string; reason: string }>;
  };
  server_now: string;
  closes_at: string;
  remaining_seconds: number;
  problems: EvaluationStartProblem[];
}

export interface LeaderboardEntry {
  rank: number;
  student_id: string;
  student_name: string;
  problems_solved: number;
  total_problems: number;
  total_score: number;
  avg_time_ms: number;
  peak_memory_kib: number;
  tab_switch_strikes: number;
  status: string;
  started_at?: string | null;
  submitted_at?: string | null;
  submitted_at_ist: string;
  problem_submit_ist?: string;
  cumulative_submit_seconds?: number;
  cumulative_time_label?: string;
  total_attempts?: number;
}

export interface ActiveLabSessionAllocation {
  lab_session_id: number;
  title: string;
  kind: string;
  cpu_milli: number;
  ram_mib: number;
  vram_mib?: number;
  used_cpu_milli?: number;
  used_ram_mib?: number;
  used_vram_mib?: number;
  free_cpu_milli?: number;
  free_ram_mib?: number;
  free_vram_mib?: number;
  queued_jobs?: number;
}

export interface ResourcesResponseData {
  resources: ResourcePool[];
  active_lab_sessions?: ActiveLabSessionAllocation[];
  session_allocated_cpu?: number;
  session_allocated_ram?: number;
  session_allocated_vram?: number;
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
