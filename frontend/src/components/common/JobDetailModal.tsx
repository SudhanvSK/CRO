import React, { useEffect, useState, useRef } from 'react';
import { JobDetail } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { StatusBadge } from './StatusBadge';
import { X, Clock, CheckCircle2, Cpu, HardDrive, Server, FileText, Activity, Radio, AlertTriangle } from 'lucide-react';

interface JobDetailModalProps {
  jobId: number;
  onClose: () => void;
}

export const JobDetailModal: React.FC<JobDetailModalProps> = ({ jobId, onClose }) => {
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const jobRef = useRef<JobDetail | null>(null);

  const fetchDetails = async () => {
    try {
      const data = await api.getJobDetail(jobId);
      setJob(data);
      jobRef.current = data;
      setLoading(false);
    } catch (err: any) {
      setError(err.message || 'Failed to load job details');
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();

    // 1. Subscribe to real-time WebSocket state changes for this specific job
    const unsub = wsService.subscribe('job_state', (evt: any) => {
      if (evt.data && evt.data.job_id === jobId) {
        fetchDetails();
      }
    });

    // 2. Active fast polling while job is in active execution states
    const interval = setInterval(() => {
      const curr = jobRef.current;
      if (curr && ['completed', 'failed', 'cancelled', 'released'].includes(curr.state.toLowerCase())) {
        // Once terminal state is reached, keep fetching once more and stop
        clearInterval(interval);
      } else {
        fetchDetails();
      }
    }, 600);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [jobId]);

  // Determine pipeline state stages
  const statesOrder = ['queued', 'admitted', 'allocated', 'running', 'completed'];
  const currentStateIndex = job ? statesOrder.indexOf(job.state.toLowerCase()) : 0;
  const isTerminal = job && ['completed', 'failed', 'cancelled', 'released'].includes(job.state.toLowerCase());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="glass-card max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-white/15 dark:border-white/15 border-slate-300 shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-white/10 dark:border-white/10 border-slate-200 flex items-center justify-between bg-slate-900/60 dark:bg-slate-900/60 bg-slate-100">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-lg">Job #{jobId}</h2>
                {job && <StatusBadge state={job.state} />}
                {!isTerminal && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20 text-[10px] font-mono">
                    <Radio className="w-3 h-3 animate-pulse" /> Live Updating
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 font-mono mt-0.5">
                {job ? `${job.type_code} • Client: ${job.user_id} • IP: ${job.client_ip || '127.0.0.1'} • Class: ${job.need_class}` : 'Loading job details...'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white dark:hover:text-white hover:text-slate-900 hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {loading && (
            <div className="text-center py-12 text-slate-400 font-mono text-sm flex items-center justify-center gap-2">
              <Activity className="w-4 h-4 animate-spin text-sky-400" />
              Loading authoritative job details...
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 dark:text-rose-300 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>Failed to load job: {error}</span>
            </div>
          )}

          {job && (
            <>
              {/* Visual Pipeline Progression Bar */}
              <div className="p-4 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700">
                    Orchestration Pipeline Progression
                  </span>
                  <span className="text-[11px] font-mono text-slate-400 dark:text-slate-400 text-slate-600">
                    State: <strong className="text-sky-400 uppercase">{job.state}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5 font-mono text-[11px] text-center">
                  {statesOrder.map((st, idx) => {
                    const isPassed = currentStateIndex > idx || job.state === 'released';
                    const isCurrent = job.state.toLowerCase() === st;
                    return (
                      <div
                        key={st}
                        className={`py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${
                          isCurrent
                            ? 'bg-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-800 border-sky-500/50 font-bold shadow-md ring-1 ring-sky-500/40 animate-pulse'
                            : isPassed
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20 font-semibold'
                            : 'bg-white/5 dark:bg-white/5 bg-slate-100 text-slate-500 dark:text-slate-500 border-transparent'
                        }`}
                      >
                        <span className="uppercase text-[10px]">{st}</span>
                        {isPassed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : isCurrent ? (
                          <div className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-ping" />
                        ) : (
                          <div className="w-1.5 h-1.5 rounded-full bg-slate-600" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Resource Requirements Banner */}
              <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-slate-900/40 dark:bg-slate-900/40 bg-slate-50 border border-white/5 dark:border-white/5 border-slate-200">
                <div className="flex items-center gap-2.5">
                  <Cpu className="w-4 h-4 text-cyan-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">CPU Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800">
                      {(job.resources.cpu_milli / 1000).toFixed(1)} Cores ({job.resources.cpu_milli}m)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Server className="w-4 h-4 text-purple-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">RAM Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800">
                      {job.resources.ram_mib} MiB
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <HardDrive className="w-4 h-4 text-amber-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">Discrete VRAM</span>
                    <span className="font-mono text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800">
                      {job.resources.vram_mib > 0 ? `${job.resources.vram_mib} MiB` : '0 MiB (Host CPU Mode)'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Execution Attempts & Test Results */}
              {job.attempts.length > 0 && (
                <div>
                  <h3 className="text-xs uppercase tracking-wider font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-3 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Worker Execution Attempts ({job.attempts.length})
                  </h3>
                  <div className="space-y-3">
                    {job.attempts.map((att) => (
                      <div key={att.attempt_no} className="p-4 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/5 dark:border-white/5 border-slate-200">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-semibold text-xs text-slate-200 dark:text-slate-200 text-slate-800">
                            Attempt #{att.attempt_no} {att.end_reason ? `(${att.end_reason})` : ''}
                          </span>
                          <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                            att.verdict === 'Accepted'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          }`}>
                            {att.verdict || 'Executing in Sandbox...'}
                          </span>
                        </div>

                        {att.test_results.length > 0 && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs font-mono">
                              <thead>
                                <tr className="text-slate-400 border-b border-white/5 dark:border-white/5 border-slate-200">
                                  <th className="pb-2">Case</th>
                                  <th className="pb-2">Verdict</th>
                                  <th className="pb-2">Time (ms)</th>
                                  <th className="pb-2">Memory (KiB)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/5 dark:divide-white/5 divide-slate-200">
                                {att.test_results.map((tr) => (
                                  <tr key={tr.case_no} className="text-slate-300 dark:text-slate-300 text-slate-700">
                                    <td className="py-2">Test Case #{tr.case_no}</td>
                                    <td className="py-2">
                                      <span className={tr.verdict === 'Accepted' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                        {tr.verdict}
                                      </span>
                                    </td>
                                    <td className="py-2">{tr.time_ms} ms</td>
                                    <td className="py-2">{tr.memory_kib} KiB</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {att.stdout && (
                          <div className="mt-3">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                              Sandbox Console Output (stdout)
                            </span>
                            <pre className="p-3 rounded-lg bg-black/60 border border-white/10 font-mono text-[11px] text-emerald-400 max-h-56 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                              {att.stdout}
                            </pre>
                          </div>
                        )}

                        {att.stderr && (
                          <div className="mt-3">
                            <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">
                              Sandbox Errors (stderr)
                            </span>
                            <pre className="p-3 rounded-lg bg-rose-950/30 border border-rose-500/20 font-mono text-[11px] text-rose-300 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                              {att.stderr}
                            </pre>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* State Transition History Timeline */}
              <div>
                <h3 className="text-xs uppercase tracking-wider font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-400" />
                  State Transition History (Audit Trail)
                </h3>
                <div className="relative pl-6 space-y-3 border-l-2 border-white/10 dark:border-white/10 border-slate-300 ml-2">
                  {job.history.map((h, i) => (
                    <div key={i} className="relative group">
                      <div className="absolute -left-[31px] top-1 w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-sky-400" />
                      <div className="p-3 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/5 dark:border-white/5 border-slate-200 text-xs">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono font-medium text-slate-200 dark:text-slate-200 text-slate-800">
                            {h.from_state} ➔ <span className="text-sky-400 font-bold">{h.to_state}</span>
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {new Date(h.at).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{h.reason || 'Normal progression'}</span>
                          <span className="font-mono px-1.5 py-0.5 rounded bg-white/5 text-slate-300 dark:text-slate-300 text-slate-700">{h.actor}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/10 dark:border-white/10 border-slate-200 flex justify-end bg-slate-900/60 dark:bg-slate-900/60 bg-slate-100">
          <button
            onClick={onClose}
            className="tactile-btn tactile-btn-secondary px-5 py-2 text-xs rounded-xl"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
