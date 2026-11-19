import {
  User,
  JobSummary,
  JobDetail,
  QueueStatus,
  ProblemSummary,
  ProblemDetail,
  LabSessionItem,
  ResourcesResponseData
} from '../types';

const API_BASE = '/api';

class ApiService {
  private token: string | null = null;

  constructor() {
    this.token = localStorage.getItem('cro_token');
  }

  setToken(token: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('cro_token', token);
    } else {
      localStorage.removeItem('cro_token');
    }
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> || {}),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });

    if (!res.ok) {
      let errorMsg = `HTTP Error ${res.status}`;
      try {
        const errorData = await res.json();
        errorMsg = errorData.detail || errorData.message || JSON.stringify(errorData);
      } catch {
        errorMsg = res.statusText || errorMsg;
      }
      throw new Error(errorMsg);
    }

    return res.json() as Promise<T>;
  }

  // --- Auth ---
  async login(userId: string, password: string):Promise<{ token: string; user: User; expires_at: string }> {
    const res = await this.request<{
      token: string;
      user_id: string;
      role: 'student' | 'faculty' | 'admin';
      full_name: string;
      expires_at: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, password }),
    });

    const user: User = {
      user_id: res.user_id,
      role: res.role,
      full_name: res.full_name,
      email: `${res.user_id}@kletech.ac.in`,
    };

    this.setToken(res.token);
    return { token: res.token, user, expires_at: res.expires_at };
  }

  async getMe(): Promise<User> {
    return this.request<User>('/auth/me');
  }

  logout() {
    this.setToken(null);
  }

  // --- Jobs ---
  async listJobs(params?: { owner?: string; state?: string; limit?: number; offset?: number }): Promise<{ total: number; jobs: JobSummary[] }> {
    const query = new URLSearchParams();
    if (params?.owner) query.append('owner', params.owner);
    if (params?.state) query.append('state', params.state);
    if (params?.limit) query.append('limit', params.limit.toString());
    if (params?.offset) query.append('offset', params.offset.toString());

    const qs = query.toString() ? `?${query.toString()}` : '';
    return this.request<{ total: number; jobs: JobSummary[] }>(`/jobs${qs}`);
  }

  async getJobDetail(jobId: number): Promise<JobDetail> {
    return this.request<JobDetail>(`/jobs/${jobId}`);
  }

  async submitJob(data: {
    workload_type: string;
    problem_id?: number | null;
    lab_session_id?: number | null;
    cpu_milli: number;
    ram_mib: number;
    vram_mib: number;
    time_limit_s: number;
    source_code?: string;
    command?: string;
    language?: string;
    custom_input?: string;
    client_ip?: string;
  }): Promise<{ job_id: number; state: string; need_class: number; submitted_at: string }> {
    return this.request('/jobs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async cancelJob(jobId: number): Promise<{ job_id: number; status: string; message: string }> {
    return this.request(`/jobs/${jobId}/cancel`, {
      method: 'POST',
    });
  }

  async deleteJob(jobId: number): Promise<{ job_id: number; deleted: boolean; message: string }> {
    return this.request(`/jobs/${jobId}`, {
      method: 'DELETE',
    });
  }

  // --- Resources ---
  async getResources(): Promise<ResourcesResponseData> {
    return this.request<ResourcesResponseData>('/resources');
  }

  // --- Queue ---
  async getQueueStatus(): Promise<QueueStatus> {
    return this.request<QueueStatus>('/queue');
  }

  // --- Admin ---
  async setPolicy(policy: 'fcfs' | 'need_based_priority'): Promise<{ active_policy: string; updated_by: string }> {
    return this.request('/admin/policy', {
      method: 'PUT',
      body: JSON.stringify({ policy }),
    });
  }

  async pauseAdmission(reason: string): Promise<{ admission_paused: boolean; reason: string; paused_by: string }> {
    return this.request('/admin/admission/pause', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async resumeAdmission(): Promise<{ admission_paused: boolean; resumed_by: string }> {
    return this.request('/admin/admission/resume', {
      method: 'POST',
    });
  }

  async reconcileAllocations(): Promise<{ reconciled: boolean; resource_checks: any[] }> {
    return this.request('/admin/reconcile');
  }

  // --- Problems ---
  async listProblems(): Promise<ProblemSummary[]> {
    return this.request<ProblemSummary[]>('/problems');
  }

  async getProblem(problemId: number): Promise<ProblemDetail> {
    return this.request<ProblemDetail>(`/problems/${problemId}`);
  }

  async createProblem(data: {
    title: string;
    description: string;
    time_limit_ms: number;
    memory_limit_mib: number;
    test_cases: Array<{
      case_no: number;
      input_text: string;
      expected_output: string;
      is_sample: boolean;
    }>;
  }): Promise<ProblemSummary> {
    return this.request('/problems', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteProblem(problemId: number): Promise<{ deleted: boolean; message: string }> {
    return this.request(`/problems/${problemId}`, {
      method: 'DELETE',
    });
  }

  async updateProblem(problemId: number, data: {
    title?: string;
    description?: string;
    time_limit_ms?: number;
    memory_limit_mib?: number;
  }): Promise<ProblemSummary> {
    return this.request(`/problems/${problemId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async listProblemTestCases(problemId: number): Promise<Array<{
    case_no: number;
    is_sample: boolean;
    input_text: string;
    expected_output: string;
  }>> {
    return this.request(`/problems/${problemId}/test_cases`);
  }

  async addProblemTestCase(problemId: number, data: {
    case_no: number;
    input_text: string;
    expected_output: string;
    is_sample: boolean;
  }): Promise<any> {
    return this.request(`/problems/${problemId}/test_cases`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateProblemTestCase(problemId: number, caseNo: number, data: {
    input_text?: string;
    expected_output?: string;
    is_sample?: boolean;
  }): Promise<any> {
    return this.request(`/problems/${problemId}/test_cases/${caseNo}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteProblemTestCase(problemId: number, caseNo: number): Promise<any> {
    return this.request(`/problems/${problemId}/test_cases/${caseNo}`, {
      method: 'DELETE',
    });
  }

  // --- Users & Roster ---
  async listUsers(role?: string): Promise<Array<{
    user_id: string;
    role: string;
    full_name: string;
    email: string;
    created_at: string;
    job_count: number;
  }>> {
    const qs = role ? `?role=${role}` : '';
    return this.request(`/users${qs}`);
  }

  async createUser(data: {
    user_id: string;
    role: string;
    full_name: string;
    email: string;
    password: string;
  }): Promise<{
    user_id: string;
    role: string;
    full_name: string;
    email: string;
    created_at: string;
    job_count: number;
  }> {
    return this.request('/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async deleteUser(userId: string): Promise<{ deleted: boolean; user_id: string; message: string }> {
    return this.request(`/users/${userId}`, {
      method: 'DELETE',
    });
  }

  async updateUser(userId: string, data: {
    full_name?: string;
    email?: string;
    password?: string;
    role?: string;
  }): Promise<any> {
    return this.request(`/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // --- Lab Sessions ---
  async listLabSessions(): Promise<LabSessionItem[]> {
    return this.request<LabSessionItem[]>('/lab-sessions');
  }

  async createLabSession(data: {
    title: string;
    kind: 'exam' | 'lab';
    opens_at: string;
    closes_at: string;
    cpu_milli?: number;
    ram_mib?: number;
  }): Promise<LabSessionItem> {
    return this.request('/lab-sessions', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateLabSession(sessionId: number, data: {
    title?: string;
    kind?: 'exam' | 'lab';
    opens_at?: string;
    closes_at?: string;
    cpu_milli?: number;
    ram_mib?: number;
  }): Promise<LabSessionItem> {
    return this.request(`/lab-sessions/${sessionId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteLabSession(sessionId: number): Promise<{ message: string; deleted: boolean }> {
    return this.request(`/lab-sessions/${sessionId}`, {
      method: 'DELETE',
    });
  }
  // --- System & Hardware Info ---
  async getSystemInfo(): Promise<any> {
    return this.request('/system/info');
  }

  async getNetworkInfo(): Promise<any> {
    return this.request('/system/network');
  }

  async setCapacityMode(mode: string): Promise<any> {
    return this.request('/system/capacity-mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  }
}

export const api = new ApiService();
