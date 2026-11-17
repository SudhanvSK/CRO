import React, { useEffect, useState } from 'react';
import { JobSummary, User } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { StatusBadge } from '../../components/common/StatusBadge';
import { JobDetailModal } from '../../components/common/JobDetailModal';
import { SubmitWorkloadModal } from '../../components/common/SubmitWorkloadModal';
import {
  Layers,
  PlusCircle,
  RefreshCw,
  Eye,
  XCircle,
  Trash2
} from 'lucide-react';

interface StudentDashboardProps {
  user: User;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({ user }) => {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);

  const fetchJobs = async () => {
    try {
      const res = await api.listJobs({
        owner: user.role === 'student' ? 'me' : 'all',
        state: stateFilter === 'all' ? undefined : stateFilter,
      });
      setJobs(res.jobs);
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();

    // Subscribe to real-time WebSocket state transitions
    const unsub = wsService.subscribe('job_state', () => {
      fetchJobs();
    });

    return () => {
      unsub();
    };
  }, [stateFilter]);

  const handleCancelJob = async (jobId: number) => {
    if (!confirm(`Cancel Job #${jobId}?`)) return;
    try {
      await api.cancelJob(jobId);
      fetchJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to cancel job');
    }
  };

  const handleDeleteJob = async (jobId: number) => {
    if (!confirm(`Permanently delete Job #${jobId} and its execution history?`)) return;
    try {
      await api.deleteJob(jobId);
      fetchJobs();
    } catch (err: any) {
      alert(err.message || 'Failed to delete job');
    }
  };

  // Quick metrics
  const totalCount = jobs.length;
  const runningCount = jobs.filter((j) => j.state === 'running').length;
  const queuedCount = jobs.filter((j) => j.state === 'queued' || j.state === 'admitted').length;
  const completedCount = jobs.filter((j) => j.state === 'completed' || j.state === 'released').length;
  const failedCount = jobs.filter((j) => j.state === 'failed').length;

  return (
    <div className="space-y-6">
      {/* Top Banner & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Layers className="w-5 h-5 text-sky-400" />
            {user.role === 'student' ? 'My Computing Workloads' : 'Platform Workload Overview'}
          </h1>
          <p className="text-xs text-slate-400 font-mono mt-0.5">
            Real-time status tracking across E1 execution, E2 scheduler, E3 capacity, and E4 telemetry
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchJobs()}
            className="tactile-btn tactile-btn-secondary p-2.5 rounded-xl text-slate-300"
            title="Refresh workloads"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowSubmitModal(true)}
            className="tactile-btn tactile-btn-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-lg shadow-sky-500/20"
          >
            <PlusCircle className="w-4 h-4" />
            Submit Workload
          </button>
        </div>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="glass-card p-4 border border-white/5">
          <span className="text-[11px] font-semibold text-slate-400 block mb-1">Total Jobs</span>
          <span className="text-2xl font-bold font-mono text-slate-100">{totalCount}</span>
        </div>
        <div className="glass-card p-4 border border-amber-500/20 bg-amber-500/5">
          <span className="text-[11px] font-semibold text-amber-300 block mb-1">Queued / Admitted</span>
          <span className="text-2xl font-bold font-mono text-amber-400">{queuedCount}</span>
        </div>
        <div className="glass-card p-4 border border-sky-500/20 bg-sky-500/5">
          <span className="text-[11px] font-semibold text-sky-300 block mb-1">Running</span>
          <span className="text-2xl font-bold font-mono text-sky-400">{runningCount}</span>
        </div>
        <div className="glass-card p-4 border border-emerald-500/20 bg-emerald-500/5">
          <span className="text-[11px] font-semibold text-emerald-300 block mb-1">Completed</span>
          <span className="text-2xl font-bold font-mono text-emerald-400">{completedCount}</span>
        </div>
        <div className="glass-card p-4 border border-rose-500/20 bg-rose-500/5">
          <span className="text-[11px] font-semibold text-rose-300 block mb-1">Failed</span>
          <span className="text-2xl font-bold font-mono text-rose-400">{failedCount}</span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 glass-card border border-white/5">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {['all', 'queued', 'running', 'completed', 'failed', 'cancelled', 'released'].map((s) => (
            <button
              key={s}
              onClick={() => setStateFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${
                stateFilter === s
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-400 font-mono">
          Showing {jobs.length} workloads
        </span>
      </div>

      {/* Workload Table */}
      <div className="glass-card overflow-hidden border border-white/10 shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-slate-900/60 text-slate-400 font-semibold tracking-wider uppercase text-[11px]">
                <th className="py-3.5 px-4">Job ID</th>
                <th className="py-3.5 px-4">Category</th>
                <th className="py-3.5 px-4">User</th>
                <th className="py-3.5 px-4">Need Class</th>
                <th className="py-3.5 px-4">Resources (CPU / RAM / GPU)</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Verdict</th>
                <th className="py-3.5 px-4">Submitted</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    Loading workloads...
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    No workloads found matching current filter.
                  </td>
                </tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.job_id} className="hover:bg-white/5 transition-colors group">
                    <td className="py-3 px-4 font-bold text-slate-200">#{j.job_id}</td>
                    <td className="py-3 px-4 text-slate-300 font-sans font-medium">{j.type_code}</td>
                    <td className="py-3 px-4">
                      <span className="text-slate-300 block">{j.user_id}</span>
                      <span className="text-[10px] text-slate-500 font-mono block">IP: {j.client_ip || '127.0.0.1'}</span>
                    </td>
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
                      {j.cpu_milli}m / {j.ram_mib}M {j.vram_mib > 0 ? `/ ${j.vram_mib}M GPU` : ''}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge state={j.state} size="sm" />
                    </td>
                    <td className="py-3 px-4">
                      {j.verdict ? (
                        <span className={j.verdict === 'Accepted' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {j.verdict}
                        </span>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-[11px]">
                      {new Date(j.submitted_at).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setSelectedJobId(j.job_id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                          title="View job transition history & logs"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {['queued', 'admitted', 'running'].includes(j.state) && (
                          <button
                            onClick={() => handleCancelJob(j.job_id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Cancel job"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                        {['completed', 'failed', 'cancelled', 'released'].includes(j.state) && (
                          <button
                            onClick={() => handleDeleteJob(j.job_id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Delete job record"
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

      {/* Modals */}
      {selectedJobId && (
        <JobDetailModal
          jobId={selectedJobId}
          onClose={() => setSelectedJobId(null)}
        />
      )}

      {showSubmitModal && (
        <SubmitWorkloadModal
          onClose={() => setShowSubmitModal(false)}
          onSuccess={(jobId) => {
            setShowSubmitModal(false);
            fetchJobs();
            setSelectedJobId(jobId);
          }}
        />
      )}
    </div>
  );
};
