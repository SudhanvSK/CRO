import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { QueueStatus } from '../../types';
import { Shield, ToggleLeft, ToggleRight, PauseCircle, PlayCircle, RefreshCw, CheckCircle2, AlertTriangle, Layers } from 'lucide-react';

export const AdminDashboard: React.FC = () => {
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [pauseReason, setPauseReason] = useState('Scheduled host memory maintenance');
  const [reconciliationResult, setReconciliationResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchStatus = async () => {
    try {
      const q = await api.getQueueStatus();
      setQueueStatus(q);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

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

  return (
    <div className="space-y-6">
      {/* Title */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
            <Shield className="w-5 h-5 text-rose-400" />
            Administrator Platform Controls
          </h1>
          <p className="text-xs text-slate-400 font-mono mt-0.5">
            Manage scheduling policy, pause admission loops, and verify E3 transactional reconciliation
          </p>
        </div>

        <button
          onClick={fetchStatus}
          className="tactile-btn tactile-btn-secondary p-2 rounded-xl text-slate-300"
          title="Refresh Controls"
        >
          <RefreshCw className="w-4 h-4" />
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

      {/* Control Grid */}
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
  );
};
