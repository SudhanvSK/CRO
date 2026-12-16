import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { QueueStatus, JobSummary } from '../../types';
import { StatusBadge } from '../../components/common/StatusBadge';
import { JobDetailModal } from '../../components/common/JobDetailModal';
import { formatTime24IST } from '../../utils/formatters';
import {
  Shield,
  ToggleLeft,
  ToggleRight,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Users,
  UserPlus,
  Trash2,
  Eye,
  Sliders,
  Pencil,
  X
} from 'lucide-react';

interface ManagedUser {
  user_id: string;
  role: string;
  full_name: string;
  email: string;
  created_at: string;
  job_count: number;
}

export const AdminDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'controls' | 'users' | 'workloads'>('controls');
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [pauseReason, setPauseReason] = useState('Scheduled host memory maintenance');
  const [reconciliationResult, setReconciliationResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // User Management state
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [userRoleFilter, setUserRoleFilter] = useState<string>('all');
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [newUserId, setNewUserId] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<'faculty' | 'student'>('student');
  const [newPassword, setNewPassword] = useState('WelcomePassword123');
  const [editingUser, setEditingUser] = useState<any | null>(null);

  // Workload Management state
  const [clusterJobs, setClusterJobs] = useState<JobSummary[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);

  const fetchStatus = async () => {
    try {
      const q = await api.getQueueStatus();
      setQueueStatus(q);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const fetchUsers = async () => {
    try {
      const roleParam = userRoleFilter === 'all' ? undefined : userRoleFilter;
      const res = await api.listUsers(roleParam);
      setUsers(res);
    } catch (err: any) {
      console.error('Failed to load users:', err);
    }
  };

  const fetchClusterJobs = async () => {
    try {
      const res = await api.listJobs({ owner: 'all' });
      setClusterJobs(res.jobs);
    } catch (err: any) {
      console.error('Failed to load cluster jobs:', err);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (activeTab === 'users') {
      fetchUsers();
    } else if (activeTab === 'workloads') {
      fetchClusterJobs();
    }
  }, [activeTab, userRoleFilter]);

  const handleTogglePolicy = async () => {
    if (!queueStatus) return;
    const nextPolicy = queueStatus.active_policy === 'fcfs' ? 'need_based_priority' : 'fcfs';
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await api.setPolicy(nextPolicy as any);
      setMessage(`Scheduling policy successfully switched to: ${res.active_policy}`);
      fetchStatus();
    } catch (err: any) {
      setError(err.message || 'Failed to switch policy');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAdmission = async () => {
    if (!queueStatus) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      if (queueStatus.admission_paused) {
        await api.resumeAdmission();
        setMessage('Admissions resumed successfully. Admission cycle active.');
      } else {
        await api.pauseAdmission(pauseReason);
        setMessage(`Admissions paused: ${pauseReason}`);
      }
      fetchStatus();
    } catch (err: any) {
      setError(err.message || 'Failed to update admission guard');
    } finally {
      setLoading(false);
    }
  };

  const handleRunReconciliation = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await api.reconcileAllocations();
      setReconciliationResult(res);
      if (res.reconciled) {
        setMessage('Authoritative Reconciliation complete: 0 drift detected across all resource rows!');
      } else {
        setError('Reconciliation drift detected! Inspect checks below.');
      }
    } catch (err: any) {
      setError(err.message || 'Reconciliation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserId.trim() || !newFullName.trim() || !newPassword.trim()) {
      alert('User ID, Full Name, and Password are required');
      return;
    }

    try {
      const email = newEmail.trim() || `${newUserId.trim().toLowerCase()}@kletech.ac.in`;
      await api.createUser({
        user_id: newUserId.trim(),
        full_name: newFullName.trim(),
        email: email,
        role: newRole,
        password: newPassword.trim(),
      });
      setShowAddUserModal(false);
      setNewUserId('');
      setNewFullName('');
      setNewEmail('');
      setMessage(`Successfully created ${newRole} account: ${newUserId}`);
      fetchUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to create user');
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setLoading(true);
    try {
      const originalId = editingUser.original_user_id || editingUser.user_id;
      const trimmedNewId = (editingUser.user_id || '').trim();
      await api.updateUser(originalId, {
        new_user_id: trimmedNewId && trimmedNewId !== originalId ? trimmedNewId : undefined,
        full_name: editingUser.full_name,
        email: editingUser.email,
        role: editingUser.role,
        password: editingUser.password || undefined,
      });
      setMessage(`User account ${trimmedNewId || originalId} updated successfully.`);
      setEditingUser(null);
      fetchUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to update user');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    if (u.user_id === 'admin') {
      alert('The root admin account cannot be deleted.');
      return;
    }
    if (!confirm(`Are you sure you want to permanently delete user '${u.full_name}' (${u.user_id})? This will also delete all their submitted jobs and attempts.`)) {
      return;
    }

    try {
      await api.deleteUser(u.user_id);
      setMessage(`User ${u.user_id} deleted successfully.`);
      fetchUsers();
    } catch (err: any) {
      alert(err.message || 'Failed to delete user');
    }
  };

  const handleDeleteJob = async (jobId: number) => {
    if (!confirm(`Permanently purge Job #${jobId} from cluster history?`)) return;
    try {
      await api.deleteJob(jobId);
      setMessage(`Job #${jobId} deleted.`);
      fetchClusterJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to delete job');
    }
  };

  return (
    <div className="space-y-6">
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Shield className="w-5 h-5 text-rose-400" />
            Administrator Platform Controls
          </h1>
          <p className="text-xs text-slate-400 font-mono mt-0.5">
            Manage scheduling policy, pause admission loops, manage system users, and audit cluster workloads
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'users' && (
            <button
              onClick={() => setShowAddUserModal(true)}
              className="tactile-btn tactile-btn-primary px-3.5 py-2 text-xs rounded-xl flex items-center gap-1.5 font-semibold"
            >
              <UserPlus className="w-4 h-4" />
              Add User
            </button>
          )}
          <button
            onClick={() => {
              fetchStatus();
              if (activeTab === 'users') fetchUsers();
              if (activeTab === 'workloads') fetchClusterJobs();
            }}
            className="tactile-btn tactile-btn-secondary p-2 rounded-xl text-slate-300"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2">
        <button
          onClick={() => setActiveTab('controls')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'controls'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <Sliders className="w-4 h-4" />
          Platform & Engine Controls
        </button>
        <button
          onClick={() => setActiveTab('users')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'users'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <Users className="w-4 h-4" />
          User Management ({users.length})
        </button>
        <button
          onClick={() => setActiveTab('workloads')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'workloads'
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
          }`}
        >
          <Layers className="w-4 h-4" />
          Cluster Workloads ({clusterJobs.length})
        </button>
      </div>

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tab 1: Platform & Engine Controls */}
      {activeTab === 'controls' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Scheduling Policy Control */}
            <div className="glass-card p-6 border border-white/10 shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs uppercase font-semibold tracking-wider text-slate-400">E2 Policy Selection</span>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/20 uppercase">
                    {queueStatus?.active_policy || 'Loading...'}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-slate-100 mb-2">Workload Scheduling Policy</h2>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  Toggle between <strong>FCFS</strong> (strict head-of-line arrival order) and <strong>Priority by Need</strong> (derives Need Class 1 for Exams, Class 2 for Labs, and protects starving jobs via the 60-second anti-starvation guard BR-10).
                </p>
              </div>

              <div className="pt-4 border-t border-white/5 flex items-center justify-between">
                <span className="text-xs text-slate-300 font-mono">
                  Current: <strong>{queueStatus?.active_policy === 'fcfs' ? 'First-Come First-Served' : 'Priority by Need'}</strong>
                </span>
                <button
                  onClick={handleTogglePolicy}
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-2"
                >
                  {queueStatus?.active_policy === 'fcfs' ? <ToggleLeft className="w-4 h-4" /> : <ToggleRight className="w-4 h-4" />}
                  Switch to {queueStatus?.active_policy === 'fcfs' ? 'Priority by Need' : 'FCFS'}
                </button>
              </div>
            </div>

            {/* Admission Pause / Resume Guard */}
            <div className="glass-card p-6 border border-white/10 shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs uppercase font-semibold tracking-wider text-slate-400">E4 Health Guard</span>
                  <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded border uppercase ${
                    queueStatus?.admission_paused
                      ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                      : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  }`}>
                    {queueStatus?.admission_paused ? 'Admissions Paused' : 'Admissions Active'}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-slate-100 mb-2">Admission Pause & Resume</h2>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  Manually pause job admissions to protect host memory or perform hardware maintenance. Workloads continue to queue safely without being rejected.
                </p>

                {!queueStatus?.admission_paused && (
                  <div className="mb-3">
                    <input
                      type="text"
                      value={pauseReason}
                      onChange={(e) => setPauseReason(e.target.value)}
                      placeholder="Reason for pause..."
                      className="glass-input w-full text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-white/5 flex items-center justify-end">
                <button
                  onClick={handleToggleAdmission}
                  disabled={loading}
                  className={`tactile-btn px-4 py-2 text-xs rounded-xl flex items-center gap-2 font-semibold ${
                    queueStatus?.admission_paused
                      ? 'tactile-btn-primary'
                      : 'tactile-btn-danger'
                  }`}
                >
                  {queueStatus?.admission_paused ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
                  {queueStatus?.admission_paused ? 'Resume Admission Cycle' : 'Pause Admissions Now'}
                </button>
              </div>
            </div>
          </div>

          {/* Authoritative E3 Reconciliation Card */}
          <div className="glass-card p-6 border border-white/10 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  E3 Authoritative Capacity Reconciliation Audit
                </h2>
                <p className="text-xs text-slate-400 font-mono">
                  Verifies stored allocated amount equals calculated sum of open allocations for CPU, RAM, and GPUs
                </p>
              </div>

              <button
                onClick={handleRunReconciliation}
                disabled={loading}
                className="tactile-btn tactile-btn-secondary px-4 py-2 text-xs rounded-xl flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Run Reconciliation Audit
              </button>
            </div>

            {reconciliationResult && (
              <div className="mt-4 p-4 rounded-xl bg-slate-900/50 border border-white/5">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-slate-200">Reconciliation Status</span>
                  <span className={`px-2 py-0.5 rounded text-xs font-mono font-bold ${
                    reconciliationResult.reconciled
                      ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                  }`}>
                    {reconciliationResult.reconciled ? 'CONSISTENT (0 Drift)' : 'DRIFT DETECTED'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono">
                    <thead>
                      <tr className="border-b border-white/10 text-slate-400">
                        <th className="pb-2">Resource ID</th>
                        <th className="pb-2">Kind</th>
                        <th className="pb-2">GPU Index</th>
                        <th className="pb-2">Stored Allocated</th>
                        <th className="pb-2">Calculated (Open Items)</th>
                        <th className="pb-2">Drift</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {reconciliationResult.resource_checks.map((c: any) => (
                        <tr key={c.resource_id} className="text-slate-300">
                          <td className="py-2">#{c.resource_id}</td>
                          <td className="py-2 capitalize">{c.kind}</td>
                          <td className="py-2">{c.gpu_index ?? 'None'}</td>
                          <td className="py-2">{c.stored_allocated}</td>
                          <td className="py-2">{c.calculated_allocated}</td>
                          <td className="py-2">
                            <span className={c.drift === 0 ? 'text-emerald-400' : 'text-rose-400 font-bold'}>
                              {c.drift}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: User Management */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4 p-3 glass-card border border-white/5">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-medium">Filter Role:</span>
              {['all', 'faculty', 'student', 'admin'].map((role) => (
                <button
                  key={role}
                  onClick={() => setUserRoleFilter(role)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-all ${
                    userRoleFilter === role
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  {role}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400 font-mono">
              {users.length} registered accounts
            </span>
          </div>

          <div className="glass-card overflow-hidden border border-white/10 shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-slate-900/60 text-slate-400 font-semibold tracking-wider uppercase text-[11px]">
                    <th className="py-3 px-4">User ID</th>
                    <th className="py-3 px-4">Full Name</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Created At</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No users found.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.user_id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-200">{u.user_id}</td>
                        <td className="py-3 px-4 text-slate-300 font-sans font-medium">{u.full_name}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                            u.role === 'admin'
                              ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                              : u.role === 'faculty'
                              ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                              : 'bg-sky-500/10 text-sky-300 border border-sky-500/20'
                          }`}>
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-400">{u.email || '-'}</td>
                        <td className="py-3 px-4 text-slate-400 text-[11px]">
                          {u.created_at ? new Date(u.created_at).toLocaleDateString() : '-'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setEditingUser({ ...u, original_user_id: u.user_id })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                              title="Edit user details"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {u.user_id !== 'admin' && (
                              <button
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                title="Delete user account and cascade workloads"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Cluster Workloads */}
      {activeTab === 'workloads' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-3 glass-card border border-white/5">
            <span className="text-xs text-slate-300 font-mono">
              Displaying all cluster workloads across students & faculty ({clusterJobs.length} records)
            </span>
            <button
              onClick={fetchClusterJobs}
              className="tactile-btn tactile-btn-secondary px-3 py-1 text-xs rounded-lg flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Workloads
            </button>
          </div>

          <div className="glass-card overflow-hidden border border-white/10 shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-slate-900/60 text-slate-400 font-semibold tracking-wider uppercase text-[11px]">
                    <th className="py-3 px-4">Job ID</th>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Need Class</th>
                    <th className="py-3 px-4">Allocations</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono">
                  {clusterJobs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No workloads currently recorded.
                      </td>
                    </tr>
                  ) : (
                    clusterJobs.map((j) => (
                      <tr key={j.job_id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-200">#{j.job_id}</td>
                        <td className="py-3 px-4 text-slate-300">{j.user_id}</td>
                        <td className="py-3 px-4 text-slate-300 font-sans">{j.type_code}</td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            j.need_class === 1
                              ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                              : j.need_class === 2
                              ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                              : 'bg-slate-700/30 text-slate-300'
                          }`}>
                            Class {j.need_class}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {j.cpu_milli}m / {j.ram_mib}M
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge state={j.state} size="sm" />
                        </td>
                        <td className="py-3 px-4 text-slate-400 text-[11px] font-mono">
                          {formatTime24IST(j.submitted_at)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setSelectedJobId(j.job_id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                              title="Inspect state transition order"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {['completed', 'failed', 'cancelled', 'released'].includes(j.state) && (
                              <button
                                onClick={() => handleDeleteJob(j.job_id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                                title="Delete job"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add User Modal */}
      {showAddUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-rose-400" />
                Register New User Account
              </h2>
              <button
                onClick={() => setShowAddUserModal(false)}
                className="text-slate-400 hover:text-white text-lg font-bold"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Account Role</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewRole('student')}
                    className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                      newRole === 'student'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'border-white/10 text-slate-400 hover:bg-white/5'
                    }`}
                  >
                    Student
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewRole('faculty')}
                    className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                      newRole === 'faculty'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'border-white/10 text-slate-400 hover:bg-white/5'
                    }`}
                  >
                    Faculty
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  {newRole === 'student' ? 'USN / Student ID' : 'Faculty ID / Username'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={newRole === 'student' ? 'e.g. 01FE24BCS999' : 'e.g. prof_john'}
                  value={newUserId}
                  onChange={(e) => setNewUserId(e.target.value)}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  {editingUser.role === 'faculty' ? 'Faculty ID' : editingUser.role === 'admin' ? 'Admin ID' : 'Student USN / User ID'}
                </label>
                <input
                  type="text"
                  required
                  disabled={(editingUser.original_user_id || editingUser.user_id) === 'admin'}
                  value={editingUser.user_id}
                  onChange={(e) => setEditingUser({ ...editingUser, user_id: e.target.value })}
                  className="glass-input w-full text-xs font-mono disabled:opacity-60"
                  placeholder="e.g. 01FE24BCS114 or faculty1"
                />
                {(editingUser.original_user_id || editingUser.user_id) !== 'admin' && (
                  <p className="text-[10px] text-slate-400 mt-1">
                    Only Admin can change a Student USN or Faculty ID; linked sessions &amp; submissions migrate automatically.
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. John Doe"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  className="glass-input w-full text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Email (Optional)</label>
                <input
                  type="email"
                  placeholder="e.g. user@kletech.ac.in"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="glass-input w-full text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Initial Password</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddUserModal(false)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                <Pencil className="w-4 h-4 text-sky-400" />
                Edit User Account ({editingUser.original_user_id || editingUser.user_id})
              </h2>
              <button
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateUser} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Account Role</label>
                {editingUser.user_id === 'admin' ? (
                  <span className="text-xs font-mono font-bold text-rose-300">ADMIN (System Protected)</span>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingUser({ ...editingUser, role: 'student' })}
                      className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                        editingUser.role === 'student'
                          ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                          : 'border-white/10 text-slate-400 hover:bg-white/5'
                      }`}
                    >
                      Student
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingUser({ ...editingUser, role: 'faculty' })}
                      className={`py-2 text-xs font-semibold rounded-xl border transition-all ${
                        editingUser.role === 'faculty'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'border-white/10 text-slate-400 hover:bg-white/5'
                      }`}
                    >
                      Faculty
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  {editingUser.role === 'faculty' ? 'Faculty ID' : editingUser.role === 'admin' ? 'Admin ID' : 'Student USN / User ID'}
                </label>
                <input
                  type="text"
                  required
                  disabled={(editingUser.original_user_id || editingUser.user_id) === 'admin'}
                  value={editingUser.user_id}
                  onChange={(e) => setEditingUser({ ...editingUser, user_id: e.target.value })}
                  className="glass-input w-full text-xs font-mono disabled:opacity-60"
                  placeholder="e.g. 01FE24BCS114 or faculty1"
                />
                {(editingUser.original_user_id || editingUser.user_id) !== 'admin' && (
                  <p className="text-[10px] text-slate-400 mt-1">
                    Only Admin can change a Student USN or Faculty ID; linked sessions &amp; submissions migrate automatically.
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingUser.full_name}
                  onChange={(e) => setEditingUser({ ...editingUser, full_name: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Reset Password (leave empty to keep unchanged)</label>
                <input
                  type="password"
                  placeholder="New password..."
                  value={editingUser.password || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, password: e.target.value })}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Job Modal */}
      {selectedJobId && (
        <JobDetailModal
          jobId={selectedJobId}
          onClose={() => setSelectedJobId(null)}
        />
      )}
    </div>
  );
};