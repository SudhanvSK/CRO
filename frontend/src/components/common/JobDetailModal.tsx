import React, { useEffect, useState, useRef } from 'react';
import { JobDetail } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { StatusBadge } from './StatusBadge';
import { formatTime24IST, formatClientIp } from '../../utils/formatters';
import { 
  X, Clock, CheckCircle2, XCircle, Cpu, HardDrive, Server, 
  FileText, Activity, Radio, AlertTriangle, Code, Terminal, Copy, Check
} from 'lucide-react';

interface JobDetailModalProps {
  jobId: number;
  onClose: () => void;
}

export const JobDetailModal: React.FC<JobDetailModalProps> = ({ jobId, onClose }) => {
  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'code' | 'pipeline'>('overview');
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

  const handleCopyCode = () => {
    if (job?.source_code) {
      navigator.clipboard.writeText(job.source_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const handleCopyOutput = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  // Determine pipeline state stages
  const statesOrder = ['queued', 'admitted', 'allocated', 'running', 'completed'];
  const currentStateIndex = job ? statesOrder.indexOf(job.state.toLowerCase()) : 0;
  const isTerminal = job && ['completed', 'failed', 'cancelled', 'released'].includes(job.state.toLowerCase());

  const latestAttempt = job?.attempts?.[job.attempts.length - 1];
  const primaryOutput = latestAttempt?.stdout || '';
  const primaryError = latestAttempt?.stderr || '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 transition-colors">
        
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between bg-slate-50 dark:bg-slate-950/80">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-sky-500/10 dark:bg-sky-500/20 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-slate-900 dark:text-slate-100 text-lg">Workload #{jobId}</h2>
                {job && <StatusBadge state={job.state} />}
                {!isTerminal && (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20 text-[10px] font-mono">
                    <Radio className="w-3 h-3 animate-pulse" /> Live Updating
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 font-mono mt-0.5">
                {job ? `${job.type_code} • Client: ${job.user_id} • IP: ${formatClientIp(job.client_ip)} • Priority: Class ${job.need_class}` : 'Loading workload details...'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-200 dark:border-white/10 bg-slate-100/70 dark:bg-slate-950/40 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              activeTab === 'overview'
                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Code & Execution Output</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pipeline')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              activeTab === 'pipeline'
                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 font-bold'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Lifecycle & Resources</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
          {loading && (
            <div className="text-center py-12 text-slate-400 font-mono text-sm flex items-center justify-center gap-2">
              <Activity className="w-4 h-4 animate-spin text-sky-500" />
              Loading workload records...
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>Failed to load job: {error}</span>
            </div>
          )}

          {job && activeTab === 'overview' && (
            <div className="space-y-5">
              
              {/* Verdict & Run Summary Banner */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {latestAttempt?.verdict === 'Accepted' || (!latestAttempt?.verdict && (job.state === 'completed' || job.state === 'released') && latestAttempt?.end_reason === 'completed') ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  ) : latestAttempt?.verdict === 'Wrong Answer' ? (
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  ) : latestAttempt?.verdict === 'Time Limit Exceeded' || latestAttempt?.end_reason === 'timeout' ? (
                    <Clock className="w-5 h-5 text-orange-500" />
                  ) : latestAttempt?.verdict || job.state === 'failed' || job.state === 'cancelled' ? (
                    <XCircle className="w-5 h-5 text-rose-500" />
                  ) : (
                    <Clock className="w-5 h-5 text-amber-500 animate-spin" />
                  )}
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                      Execution Verdict
                    </span>
                    <span className={`text-base font-bold font-mono ${
                      latestAttempt?.verdict === 'Accepted' || (!latestAttempt?.verdict && (job.state === 'completed' || job.state === 'released') && latestAttempt?.end_reason === 'completed')
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : latestAttempt?.verdict === 'Wrong Answer'
                        ? 'text-amber-600 dark:text-amber-400'
                        : latestAttempt?.verdict === 'Time Limit Exceeded' || latestAttempt?.end_reason === 'timeout'
                        ? 'text-orange-600 dark:text-orange-400'
                        : latestAttempt?.verdict || job.state === 'failed' || job.state === 'cancelled'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}>
                      {latestAttempt?.verdict || (job.state === 'completed' || job.state === 'released' ? 'COMPLETED' : job.state.toUpperCase())}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs font-mono text-slate-600 dark:text-slate-400">
                  <div>
                    <span className="text-slate-400 block text-[10px]">CPU / RAM</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {job.resources.cpu_milli}m / {job.resources.ram_mib}MB
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Submitted At</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                      {formatTime24IST(job.submitted_at)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Exit Reason</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {latestAttempt?.end_reason || 'ok'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Submitted Code Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Code className="w-4 h-4 text-sky-500" />
                    Submitted Source Code {job.language && `(${job.language.toUpperCase()})`}
                  </span>
                  {job.source_code && (
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-mono border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition-colors"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  )}
                </div>

                {job.source_code ? (
                  <pre className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F19] text-slate-900 dark:text-[#F8FAFC] font-mono text-xs leading-relaxed max-h-72 overflow-y-auto whitespace-pre-wrap select-all">
                    {job.source_code}
                  </pre>
                ) : (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/40 text-slate-500 font-mono text-xs italic">
                    Source code not recorded on disk for this job.
                  </div>
                )}
              </div>

              {/* Custom Input (if present) */}
              {job.custom_input && (
                <div className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-amber-500" />
                    Custom Input (stdin)
                  </span>
                  <pre className="p-3 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/60 font-mono text-xs text-amber-700 dark:text-amber-400 whitespace-pre-wrap">
                    {job.custom_input}
                  </pre>
                </div>
              )}

              {/* Resulted Output Section */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Terminal className="w-4 h-4 text-emerald-500" />
                    Resulted Console Output (stdout)
                  </span>
                  {primaryOutput && (
                    <button
                      type="button"
                      onClick={() => handleCopyOutput(primaryOutput)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-mono border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 transition-colors"
                    >
                      {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedOutput ? 'Copied' : 'Copy Output'}</span>
                    </button>
                  )}
                </div>

                {primaryOutput ? (
                  <pre className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#020617] text-emerald-700 dark:text-emerald-400 font-mono text-xs leading-relaxed max-h-72 overflow-y-auto whitespace-pre-wrap select-all font-semibold">
                    {primaryOutput}
                  </pre>
                ) : (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-slate-950/40 text-slate-500 font-mono text-xs italic">
                    {job.state === 'running' || job.state === 'queued' || job.state === 'admitted'
                      ? 'Workload is currently executing in sandbox... output will appear once completed.'
                      : 'No standard output produced.'}
                  </div>
                )}
              </div>

              {/* Resulted Errors (stderr) */}
              {primaryError && (
                <div className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Standard Errors / Diagnostics (stderr)
                  </span>
                  <pre className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-500/20 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 font-mono text-xs leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap select-all">
                    {primaryError}
                  </pre>
                </div>
              )}

              {/* Test Results Breakdown (if evaluated against testcases) */}
              {latestAttempt && (latestAttempt.test_results?.length > 0 || job.private_cases_locked) && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Test Case Evaluation Results ({latestAttempt.test_results.filter(t => t.verdict === 'Accepted').length}/{latestAttempt.test_results.length})
                    </span>
                    {job.private_cases_locked && (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px] font-mono">
                        Private test cases locked until exam ends
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    {latestAttempt.test_results.map((tr) => (
                      <div
                        key={tr.case_no}
                        className={`p-3.5 rounded-xl border text-xs font-mono space-y-2.5 ${
                          tr.verdict === 'Accepted'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {tr.verdict === 'Accepted' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                            )}
                            <span className="font-bold">Test Case #{tr.case_no}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                              tr.is_sample
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                                : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                            }`}>
                              {tr.is_sample ? 'Sample' : 'Private'}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-[11px]">
                            <span>{tr.time_ms} ms</span>
                            <span>{tr.memory_kib} KiB</span>
                            <span className="font-bold uppercase">{tr.verdict}</span>
                          </div>
                        </div>

                        {(tr.input_data !== undefined && tr.input_data !== null) || (tr.expected_output !== undefined && tr.expected_output !== null) ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                                Input (stdin)
                              </span>
                              <pre className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 whitespace-pre-wrap text-[11px] max-h-32 overflow-y-auto">
                                {tr.input_data || '(empty)'}
                              </pre>
                            </div>
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                                Expected Output
                              </span>
                              <pre className="p-2.5 rounded-lg bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 whitespace-pre-wrap text-[11px] max-h-32 overflow-y-auto">
                                {tr.expected_output || '(empty)'}
                              </pre>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          )}

          {job && activeTab === 'pipeline' && (
            <div className="space-y-5">
              {/* Visual Pipeline Progression Bar */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-white/10">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Pipeline Progression
                  </span>
                  <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    State: <strong className="text-sky-500 uppercase">{job.state}</strong>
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
                            ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/50 font-bold shadow-md'
                            : isPassed
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 font-semibold'
                            : 'bg-slate-100 dark:bg-white/5 text-slate-400 border-transparent'
                        }`}
                      >
                        <span className="uppercase text-[10px]">{st}</span>
                        {isPassed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        ) : isCurrent ? (
                          <div className="w-2.5 h-2.5 rounded-full bg-sky-500 animate-ping" />
                        ) : (
                          <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Resource Requirements Banner */}
              <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2.5">
                  <Cpu className="w-4 h-4 text-cyan-500" />
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">CPU Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {(job.resources.cpu_milli / 1000).toFixed(1)} Cores ({job.resources.cpu_milli}m)
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Server className="w-4 h-4 text-purple-500" />
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">RAM Allocated</span>
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {job.resources.ram_mib} MiB
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <HardDrive className="w-4 h-4 text-amber-500" />
                  <div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">GPU VRAM</span>
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {job.resources.vram_mib > 0 ? `${job.resources.vram_mib} MiB` : '0 MiB (Host CPU)'}
                    </span>
                  </div>
                </div>
              </div>

              {/* State Transition History Timeline */}
              <div>
                <h3 className="text-xs uppercase tracking-wider font-semibold text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-sky-500" />
                  State Transition History (Audit Trail)
                </h3>
                <div className="relative pl-6 space-y-3 border-l-2 border-slate-200 dark:border-white/10 ml-2">
                  {job.history.map((h, i) => (
                    <div key={i} className="relative group">
                      <div className="absolute -left-[31px] top-1 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-900 border-2 border-sky-500" />
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-white/10 text-xs">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                            {h.from_state} ➔ <span className="text-sky-500 font-bold">{h.to_state}</span>
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {formatTime24IST(h.at)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{h.reason || 'Normal progression'}</span>
                          <span className="font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/5 text-slate-700 dark:text-slate-300">{h.actor}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-white/10 flex justify-end bg-slate-50 dark:bg-slate-950/80">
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
