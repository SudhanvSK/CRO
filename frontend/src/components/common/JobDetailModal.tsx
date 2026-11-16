import React, { useEffect, useState } from 'react';
import { JobDetail } from '../../types';
import { api } from '../../services/api';
import { StatusBadge } from './StatusBadge';
import { X, Clock, CheckCircle2, Cpu, HardDrive, Server, FileText } from 'lucide-react';

interface JobDetailModalProps {
  jobId: number;
  onClose: () => void;
}

export const JobDetailModal: React.FC<JobDetailModalProps> = ({ jobId, onClose }) => {
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api.getJobDetail(jobId)
      .then((data) => {
        if (mounted) {
          setJob(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (mounted) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [jobId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="glass-card max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-white/15 shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-500/20 border border-sky-500/30 flex items-center justify-center">
              <FileText className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-100 text-lg">Job #{jobId}</h2>
                {job && <StatusBadge state={job.state} />}
              </div>
              <p className="text-xs text-slate-400 font-mono">
                {job ? `${job.type_code} • User: ${job.user_id} • Client IP: ${job.client_ip || '127.0.0.1'} • Need Class: ${job.need_class}` : 'Loading job details...'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {loading && (
            <div className="text-center py-12 text-slate-400 font-mono text-sm">
              Loading authoritative job details...
            </div>
          )}

          {error && (
            <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              Failed to load job: {error}
            </div>
          )}

          {job && (
            <>
              {/* Resource Requirements Banner */}
              <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-slate-900/40 border border-white/5">
                <div className="flex items-center gap-2.5">
                  <Cpu className="w-4 h-4 text-cyan-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">CPU Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-200">{job.resources.cpu_milli} millicores</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Server className="w-4 h-4 text-purple-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">RAM Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-200">{job.resources.ram_mib} MiB</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <HardDrive className="w-4 h-4 text-amber-400" />
                  <div>
                    <span className="text-[11px] text-slate-400 block">VRAM Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-200">{job.resources.vram_mib} MiB</span>
                  </div>
                </div>
              </div>

              {/* State Transition History Timeline */}
              <div>
                <h3 className="text-xs uppercase tracking-wider font-semibold text-slate-300 mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-400" />
                  State Transition History (FSM Audit Trail)
                </h3>
                <div className="relative pl-6 space-y-3 border-l-2 border-white/10 ml-2">
                  {job.history.map((h, i) => (
                    <div key={i} className="relative group">
                      {/* Timeline dot */}
                      <div className="absolute -left-[31px] top-1 w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-sky-400" />
                      <div className="p-3 rounded-lg bg-slate-900/50 border border-white/5 text-xs">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono font-medium text-slate-200">
                            {h.from_state} ➔ <span className="text-sky-300 font-bold">{h.to_state}</span>
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {new Date(h.at).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>{h.reason || 'Normal progression'}</span>
                          <span className="font-mono px-1.5 py-0.5 rounded bg-white/5 text-slate-300">{h.actor}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Execution Attempts & Test Results */}
              {job.attempts.length > 0 && (
                <div>
                  <h3 className="text-xs uppercase tracking-wider font-semibold text-slate-300 mb-3 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Execution Attempts ({job.attempts.length})
                  </h3>
                  <div className="space-y-3">
                    {job.attempts.map((att) => (
                      <div key={att.attempt_no} className="p-4 rounded-xl bg-slate-900/50 border border-white/5">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-semibold text-xs text-slate-200">
                            Attempt #{att.attempt_no} {att.end_reason ? `(${att.end_reason})` : ''}
                          </span>
                          <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                            att.verdict === 'Accepted'
                              ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                          }`}>
                            {att.verdict || 'Running'}
                          </span>
                        </div>

                        {att.test_results.length > 0 && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="text-slate-400 border-b border-white/5">
                                  <th className="pb-2">Case</th>
                                  <th className="pb-2">Verdict</th>
                                  <th className="pb-2">Time</th>
                                  <th className="pb-2">Memory</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/5 font-mono">
                                {att.test_results.map((tr) => (
                                  <tr key={tr.case_no} className="text-slate-300">
                                    <td className="py-2">Test Case #{tr.case_no}</td>
                                    <td className="py-2">
                                      <span className={tr.verdict === 'Accepted' ? 'text-emerald-400' : 'text-rose-400'}>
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
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-white/10 flex justify-end bg-slate-900/60">
          <button
            onClick={onClose}
            className="tactile-btn tactile-btn-secondary px-5 py-2 text-xs rounded-lg"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
