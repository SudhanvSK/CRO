import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { X, Send, Cpu, Server, HardDrive, Clock, Code, AlertTriangle } from 'lucide-react';

interface SubmitWorkloadModalProps {
  onClose: () => void;
  onSuccess: (jobId: number) => void;
}

export const SubmitWorkloadModal: React.FC<SubmitWorkloadModalProps> = ({ onClose, onSuccess }) => {
  const [workloadType, setWorkloadType] = useState('code_eval');
  const [cpuMilli, setCpuMilli] = useState(1000);
  const [ramMib, setRamMib] = useState(512);
  const [vramMib, setVramMib] = useState(0);
  const [timeLimitS, setTimeLimitS] = useState(5);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(1);
  const [selectedLabSessionId, setSelectedLabSessionId] = useState<number | null>(1);
  const [sourceCode, setSourceCode] = useState(
    '#include <stdio.h>\n\nint main() {\n    int a, b;\n    if (scanf("%d %d", &a, &b) == 2) {\n        printf("%d\\n", a + b);\n    }\n    return 0;\n}'
  );
  const [command, setCommand] = useState('python3 -c "import time; time.sleep(1); print(\'Execution complete\')"');

  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listProblems().then(setProblems).catch(console.error);
    api.listLabSessions().then(setLabSessions).catch(console.error);
  }, []);

  const handleTypeChange = (type: string) => {
    setWorkloadType(type);
    if (type === 'code_eval') {
      setCpuMilli(1000);
      setRamMib(512);
      setVramMib(0);
      setTimeLimitS(5);
    } else if (type === 'cpu_intensive') {
      setCpuMilli(8000);
      setRamMib(4096);
      setVramMib(0);
      setTimeLimitS(30);
    } else if (type === 'memory_intensive') {
      setCpuMilli(4000);
      setRamMib(16384);
      setVramMib(0);
      setTimeLimitS(30);
    } else if (type === 'gpu_intensive') {
      setCpuMilli(4000);
      setRamMib(8192);
      setVramMib(4096);
      setTimeLimitS(60);
    } else if (type === 'mixed') {
      setCpuMilli(8000);
      setRamMib(16384);
      setVramMib(4096);
      setTimeLimitS(60);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload: any = {
        workload_type: workloadType,
        cpu_milli: cpuMilli,
        ram_mib: ramMib,
        vram_mib: vramMib,
        time_limit_s: timeLimitS,
        lab_session_id: selectedLabSessionId,
      };

      if (workloadType === 'code_eval') {
        payload.problem_id = selectedProblemId;
        payload.source_code = sourceCode;
      } else {
        payload.command = command;
      }

      const res = await api.submitJob(payload);
      onSuccess(res.job_id);
    } catch (err: any) {
      setError(err.message || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="glass-card max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-white/15 shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between bg-slate-900/60">
          <div>
            <h2 className="font-bold text-slate-100 text-lg">Submit Workload</h2>
            <p className="text-xs text-slate-400">Dispatch heterogeneous compute request to E2 Scheduler</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Workload Type Selector */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-2">
              Workload Category
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {[
                { id: 'code_eval', label: 'Code Eval' },
                { id: 'cpu_intensive', label: 'CPU Bound' },
                { id: 'memory_intensive', label: 'RAM Bound' },
                { id: 'gpu_intensive', label: 'GPU Bound' },
                { id: 'mixed', label: 'Mixed' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleTypeChange(t.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-all text-center ${
                    workloadType === t.id
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/40 shadow-sm'
                      : 'bg-slate-900/40 text-slate-400 border-white/5 hover:bg-white/5'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Problem & Session Selector for Code Eval */}
          {workloadType === 'code_eval' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Problem</label>
                <select
                  value={selectedProblemId || ''}
                  onChange={(e) => setSelectedProblemId(Number(e.target.value))}
                  className="glass-input w-full text-xs"
                >
                  {problems.map((p) => (
                    <option key={p.problem_id} value={p.problem_id} className="bg-slate-900 text-white">
                      #{p.problem_id} - {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Lab Session (Priority Need Class)</label>
                <select
                  value={selectedLabSessionId || ''}
                  onChange={(e) => setSelectedLabSessionId(e.target.value ? Number(e.target.value) : null)}
                  className="glass-input w-full text-xs"
                >
                  <option value="" className="bg-slate-900 text-slate-400">None (Default Need Class 2)</option>
                  {labSessions.map((s) => (
                    <option key={s.lab_session_id} value={s.lab_session_id} className="bg-slate-900 text-white">
                      {s.title} ({s.kind.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Resources Sliders */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-slate-900/40 border border-white/5">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" /> CPU (milli)
              </label>
              <input
                type="number"
                min="100"
                max="28800"
                step="100"
                value={cpuMilli}
                onChange={(e) => setCpuMilli(Number(e.target.value))}
                className="glass-input w-full text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <Server className="w-3.5 h-3.5 text-purple-400" /> RAM (MiB)
              </label>
              <input
                type="number"
                min="64"
                max="117964"
                step="128"
                value={ramMib}
                onChange={(e) => setRamMib(Number(e.target.value))}
                className="glass-input w-full text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <HardDrive className="w-3.5 h-3.5 text-amber-400" /> VRAM (MiB)
              </label>
              <input
                type="number"
                min="0"
                max="14745"
                step="512"
                value={vramMib}
                onChange={(e) => setVramMib(Number(e.target.value))}
                className="glass-input w-full text-xs font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 mb-1">
                <Clock className="w-3.5 h-3.5 text-emerald-400" /> Time (s)
              </label>
              <input
                type="number"
                min="1"
                max="300"
                value={timeLimitS}
                onChange={(e) => setTimeLimitS(Number(e.target.value))}
                className="glass-input w-full text-xs font-mono"
              />
            </div>
          </div>

          {/* Payload: Source Code or Command */}
          {workloadType === 'code_eval' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Code className="w-4 h-4 text-sky-400" /> Solution Source Code (C / Python)
              </label>
              <textarea
                rows={6}
                value={sourceCode}
                onChange={(e) => setSourceCode(e.target.value)}
                className="glass-input w-full font-mono text-xs leading-relaxed"
                placeholder="Write C or Python code..."
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                <Code className="w-4 h-4 text-sky-400" /> Command / Payload Script
              </label>
              <textarea
                rows={4}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                className="glass-input w-full font-mono text-xs"
                placeholder="python3 -c '...'"
              />
            </div>
          )}

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="tactile-btn tactile-btn-secondary px-4 py-2 text-xs rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="tactile-btn tactile-btn-primary px-5 py-2 text-xs rounded-lg flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting...' : 'Dispatch Job'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
