import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { X, Send, Cpu, Server, HardDrive, Clock, Code, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

interface SubmitWorkloadModalProps {
  onClose: () => void;
  onSuccess: (jobId: number) => void;
}

export const SubmitWorkloadModal: React.FC<SubmitWorkloadModalProps> = ({ onClose, onSuccess }) => {
  const [workloadType, setWorkloadType] = useState('code_eval');
  const [cpuMilli, setCpuMilli] = useState(1000);
  const [ramMib, setRamMib] = useState(512);
  const [vramMib, setVramMib] = useState(0);
  const [durationS, setDurationS] = useState(6);
  const [timeLimitS, setTimeLimitS] = useState(10);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(1);
  const [selectedLabSessionId, setSelectedLabSessionId] = useState<number | null>(1);
  const [payloadMode, setPayloadMode] = useState<'script' | 'command'>('script');
  const [sourceCode, setSourceCode] = useState(
    '#include <stdio.h>\n\nint main() {\n    int a, b;\n    if (scanf("%d %d", &a, &b) == 2) {\n        printf("%d\\n", a + b);\n    }\n    return 0;\n}'
  );
  const [command, setCommand] = useState(
    'python3 -c "import time, math; print(\'Starting compute workload...\'); t0 = time.time(); [math.sqrt(i) for i in range(2_000_000)]; time.sleep(6); print(f\'Completed in {time.time()-t0:.2f}s\')"'
  );

  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listProblems().then(setProblems).catch(console.error);
    api.listLabSessions().then(setLabSessions).catch(console.error);
  }, []);

  // Update command and timeLimit when duration changes
  const handleDurationChange = (secs: number) => {
    setDurationS(secs);
    const timeout = Math.max(secs + 4, 10);
    setTimeLimitS(timeout);
    if (workloadType === 'cpu_intensive') {
      setCommand(
        `python3 -c "import time, math; print('Starting compute workload...'); t0 = time.time(); [math.sqrt(i) for i in range(2_000_000)]; time.sleep(${secs}); print(f'Completed in {time.time()-t0:.2f}s')"`
      );
    } else if (workloadType === 'memory_intensive') {
      setCommand(
        `python3 -c "import time; print('Allocating memory buffer...'); data = bytearray(256 * 1024 * 1024); time.sleep(${secs}); print('Memory workload completed')"`
      );
    }
  };

  const handleTypeChange = (type: string) => {
    setWorkloadType(type);
    if (type === 'code_eval') {
      setCpuMilli(1000);
      setRamMib(512);
      setVramMib(0);
      setTimeLimitS(5);
      setDurationS(2);
    } else if (type === 'cpu_intensive') {
      setCpuMilli(2000);
      setRamMib(1024);
      setVramMib(0);
      setDurationS(6);
      setTimeLimitS(10);
      setCommand(
        'python3 -c "import time, math; print(\'Starting compute workload...\'); t0 = time.time(); [math.sqrt(i) for i in range(2_000_000)]; time.sleep(6); print(f\'Completed in {time.time()-t0:.2f}s\')"'
      );
    } else if (type === 'memory_intensive') {
      setCpuMilli(2000);
      setRamMib(2048);
      setVramMib(0);
      setDurationS(6);
      setTimeLimitS(12);
      setCommand(
        'python3 -c "import time; print(\'Allocating memory buffer...\'); data = bytearray(256 * 1024 * 1024); time.sleep(6); print(\'Memory workload completed\')"'
      );
    } else if (type === 'gpu_intensive') {
      setCpuMilli(2000);
      setRamMib(2048);
      setVramMib(0);
      setDurationS(6);
      setTimeLimitS(20);
      setSourceCode(
`import sys, time

print("==> Initializing Hardware Stress Engine...")

try:
    import torch
    has_cuda = torch.cuda.is_available()
    device = torch.device("cuda" if has_cuda else "cpu")
    device_name = torch.cuda.get_device_name(0) if has_cuda else "Host CPU (No CUDA)"
    print(f"[Device] Using {device_name} (PyTorch {torch.__version__})")
    
    dim = 2048 if has_cuda else 1024
    a = torch.randn(dim, dim, device=device)
    b = torch.randn(dim, dim, device=device)
    
    start_t = time.time()
    ops = 0
    while time.time() - start_t < 5.0:
        c = torch.matmul(a, b)
        a = torch.sin(c)
        ops += 1
        if has_cuda:
            torch.cuda.synchronize()
            
    elapsed = time.time() - start_t
    gflops = (ops * 2.0 * (dim ** 3) * 1e-9) / max(elapsed, 0.001)
    print(f"[Completed] {ops} GEMM iterations in {elapsed:.2f}s")
    print(f"[Throughput] Estimated {gflops:.2f} GFLOPS ({gflops / 1000.0:.2f} TFLOPS)")

except ImportError:
    import math
    print("[Fallback] Running native multi-core CPU math stress...")
    t0 = time.time()
    ops = 0
    while time.time() - t0 < 5.0:
        _ = [math.sin(i) * math.cos(i) for i in range(100_000)]
        ops += 1
    print(f"[Completed] {ops} CPU stress iterations in {time.time()-t0:.2f}s")

print("==> Stress workload finished successfully.")`
      );
      setCommand('python3 -c "import time; print(\'GPU workload check...\'); time.sleep(6); print(\'GPU task finished\')"');
    } else if (type === 'mixed') {
      setCpuMilli(2000);
      setRamMib(2048);
      setVramMib(0);
      setDurationS(6);
      setTimeLimitS(15);
      setCommand('python3 -c "import time; print(\'Mixed compute task...\'); time.sleep(6); print(\'Mixed task finished\')"');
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
      } else if (payloadMode === 'script') {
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
      <div className="glass-card max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-white/15 dark:border-white/15 border-slate-300 shadow-2xl">
        {/* Header */}
        <div className="p-5 border-b border-white/10 dark:border-white/10 border-slate-200 flex items-center justify-between bg-slate-900/60 dark:bg-slate-900/60 bg-slate-100">
          <div>
            <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-lg">Submit Computing Workload</h2>
            <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">Dispatch workload to E2 Scheduling Queue & E3 Resource Allocator</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white dark:hover:text-white hover:text-slate-900 hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 dark:text-rose-300 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Workload Type Selector */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700 mb-2">
              Workload Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { id: 'code_eval', label: 'Code Eval', desc: 'Exam / Lab' },
                { id: 'cpu_intensive', label: 'CPU Bound', desc: 'Compute' },
                { id: 'memory_intensive', label: 'RAM Bound', desc: 'Analytics' },
                { id: 'gpu_intensive', label: 'GPU Bound', desc: 'Deep Learning' },
                { id: 'mixed', label: 'Mixed', desc: 'Heterogeneous' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleTypeChange(t.id)}
                  className={`p-2.5 text-xs font-medium rounded-xl border transition-all text-left flex flex-col justify-between ${
                    workloadType === t.id
                      ? 'bg-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-800 border-sky-500/50 shadow-md ring-1 ring-sky-500/30'
                      : 'bg-slate-900/40 dark:bg-slate-900/40 bg-white text-slate-400 dark:text-slate-400 text-slate-600 border-white/10 dark:border-white/10 border-slate-200 hover:bg-white/10'
                  }`}
                >
                  <span className="font-bold block">{t.label}</span>
                  <span className="text-[10px] opacity-75">{t.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Context Notice for Code Eval vs Compute */}
          {workloadType === 'code_eval' ? (
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-800 text-[11px] flex items-start gap-2">
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <div>
                <strong>Competitive Programming Sandbox:</strong> Runs against 2 official test cases with GCC/Python. Finishes in ~50ms per test case. To demonstrate <strong>extended resource holding</strong> on the live gauges, choose <strong>CPU Bound</strong> or <strong>RAM Bound</strong>!
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 dark:text-emerald-300 text-emerald-800 text-[11px] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                <span>
                  <strong>Simulated Workload Duration:</strong> Runs for <strong>{durationS} seconds</strong> so you can observe the CPU/RAM gauges and WebSocket telemetry.
                </span>
              </div>
              <div className="flex items-center gap-1">
                {[3, 6, 10, 15].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleDurationChange(s)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      durationS === s
                        ? 'bg-emerald-500 text-white border-emerald-600 font-bold'
                        : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                    }`}
                  >
                    {s}s
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Problem & Session Selector for Code Eval */}
          {workloadType === 'code_eval' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5">Problem</label>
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
                <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5">Lab Session (Need Class)</label>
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

          {/* Resource Selection Cards (Intuitive and Well-Formatted) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700">
                Resource Allocations Requested
              </label>
              <span className="text-[11px] font-mono text-slate-400 dark:text-slate-400 text-slate-500">
                10% Host Reserve Protected
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* CPU Selection */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                    <Cpu className="w-4 h-4 text-cyan-400" /> CPU Allocation
                  </span>
                  <span className="text-xs font-mono font-bold text-cyan-400">
                    {(cpuMilli / 1000).toFixed(1)} Cores ({cpuMilli} mCPU)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { m: 1000, label: '1 Core' },
                    { m: 2000, label: '2 Cores' },
                    { m: 4000, label: '4 Cores' },
                    { m: 8000, label: '8 Cores' },
                  ].map((preset) => (
                    <button
                      key={preset.m}
                      type="button"
                      onClick={() => setCpuMilli(preset.m)}
                      className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                        cpuMilli === preset.m
                          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                          : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* RAM Selection */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                    <Server className="w-4 h-4 text-purple-400" /> RAM Memory
                  </span>
                  <span className="text-xs font-mono font-bold text-purple-400">
                    {ramMib >= 1024 ? `${(ramMib / 1024).toFixed(1)} GB` : `${ramMib} MiB`} ({ramMib} MiB)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { m: 512, label: '512 MB' },
                    { m: 1024, label: '1 GB' },
                    { m: 2048, label: '2 GB' },
                    { m: 4096, label: '4 GB' },
                  ].map((preset) => (
                    <button
                      key={preset.m}
                      type="button"
                      onClick={() => setRamMib(preset.m)}
                      className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                        ramMib === preset.m
                          ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 font-bold'
                          : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* GPU & Timeout Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* GPU VRAM Selection */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-amber-400" /> Discrete GPU VRAM
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    {vramMib > 0 ? `${vramMib} MiB` : '0 MiB (Host: 0 GPUs)'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 dark:text-slate-400 text-slate-500 font-mono">
                  {vramMib === 0 ? '✓ Safe Mode: No discrete NVIDIA GPU requested' : `Requesting ${vramMib} MiB VRAM`}
                </div>
              </div>

              {/* Timeout Limit */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-400" /> Max Timeout Limit
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {timeLimitS} seconds
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[5, 10, 15, 30].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTimeLimitS(t)}
                      className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                        timeLimitS === t
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold'
                          : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {t}s
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Payload: Source Code or Command */}
          {workloadType === 'code_eval' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5 flex items-center gap-1.5">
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
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 flex items-center gap-1.5">
                  <Code className="w-4 h-4 text-sky-400" /> Workload Execution Payload
                </label>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/40 border border-white/10 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => setPayloadMode('script')}
                    className={`px-2 py-0.5 rounded ${
                      payloadMode === 'script'
                        ? 'bg-sky-500/20 text-sky-300 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Python Script (.py)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayloadMode('command')}
                    className={`px-2 py-0.5 rounded ${
                      payloadMode === 'command'
                        ? 'bg-sky-500/20 text-sky-300 font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Shell Command
                  </button>
                </div>
              </div>

              {payloadMode === 'script' ? (
                <div>
                  <textarea
                    rows={7}
                    value={sourceCode}
                    onChange={(e) => setSourceCode(e.target.value)}
                    className="glass-input w-full font-mono text-xs leading-relaxed text-slate-200"
                    placeholder="# Write or paste Python workload script to execute in server sandbox..."
                  />
                  <span className="text-[10px] text-slate-500 font-mono block mt-1">
                    The server executes this script inside an isolated sandbox directory (`storage/runs/cro_worker_*`).
                  </span>
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  className="glass-input w-full font-mono text-xs"
                  placeholder="python3 -c '...'"
                />
              )}
            </div>
          )}

          {/* Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/10 dark:border-white/10 border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="tactile-btn tactile-btn-secondary px-4 py-2 text-xs rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="tactile-btn tactile-btn-primary px-5 py-2 text-xs rounded-xl flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Dispatching...' : 'Dispatch Workload to Cluster'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
