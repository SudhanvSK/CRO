import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { 
  X, Send, Cpu, Server, HardDrive, Clock, Code, AlertTriangle, 
  Info, Zap, BookOpen, ShieldCheck, Terminal, Copy, Check
} from 'lucide-react';

interface SubmitWorkloadModalProps {
  onClose: () => void;
  onSuccess: (jobId: number) => void;
}

const DEFAULT_COLAB_STRESS_SCRIPT = `import sys, time, os

print("=" * 65)
print("==> [CRO SANDBOX] GOOGLE COLAB COMPUTE WORKLOAD ENGINE")
print("=" * 65)

# 1. Hardware & Environment Inspection
print(f"[Runtime] Python: {sys.version.split()[0]} | Platform: {sys.platform}")

has_torch = False
has_cuda = False
device_name = "Host CPU (Multi-threaded)"
try:
    import torch
    has_torch = True
    has_cuda = torch.cuda.is_available()
    device = torch.device("cuda" if has_cuda else "cpu")
    if has_cuda:
        device_name = f"NVIDIA GPU: {torch.cuda.get_device_name(0)}"
    print(f"[PyTorch] Version: {torch.__version__} | Target Device: {device} ({device_name})")
except Exception as e:
    print(f"[PyTorch] Not detected ({e}), utilizing standard NumPy/Math engine")

# 2. Activity / Workload Classes Specification (UCI HAR Standard)
CLASSES = ["WALKING", "WALKING_UPSTAIRS", "WALKING_DOWNSTAIRS", "SITTING", "STANDING", "LAYING"]
print(f"[Model Target] Activity Classes: {len(CLASSES)} ({CLASSES[0]}, {CLASSES[1]}...)")

# 3. Workload Benchmark Execution
print("\\n--> Commencing Hardware Compute & Memory Stress Test...")
start_time = time.time()
iterations = 0
total_flops = 0

if has_torch:
    import torch
    dim = 2048 if has_cuda else 1024
    print(f"--> Allocated Tensor Dimensions: [{dim} x {dim}] on {device}")
    a = torch.randn(dim, dim, device=device)
    b = torch.randn(dim, dim, device=device)
    
    t_bench = time.time()
    while time.time() - t_bench < 4.0:
        c = torch.matmul(a, b)
        a = torch.sin(c)
        iterations += 1
        total_flops += 2 * (dim ** 3)
        if has_cuda:
            torch.cuda.synchronize()
    elapsed = time.time() - t_bench
else:
    import math
    t_bench = time.time()
    while time.time() - t_bench < 4.0:
        _ = [math.sin(i) * math.cos(i) for i in range(100_000)]
        iterations += 1
        total_flops += 200_000
    elapsed = time.time() - t_bench

gflops = (total_flops * 1e-9) / max(elapsed, 0.001)

print("\\n" + "=" * 65)
print("==> WORKLOAD PERFORMANCE SUMMARY")
print("=" * 65)
print(f"Device Executed      : {device_name}")
print(f"Benchmark Duration   : {elapsed:.2f} s")
print(f"Completed Iterations : {iterations} passes")
print(f"Estimated Throughput : {gflops:.2f} GFLOPS ({gflops / 1000.0:.3f} TFLOPS)")
print("Status               : ACCEPTED / COMPLETED")
print("=" * 65)`;

const DEFAULT_CODE_EVAL_SOLUTION = `#include <stdio.h>

int main() {
    int a, b;
    if (scanf("%d %d", &a, &b) == 2) {
        printf("%d\\n", a + b);
    }
    return 0;
}`;

export const SubmitWorkloadModal: React.FC<SubmitWorkloadModalProps> = ({ onClose, onSuccess }) => {
  // Top-Level Mode: 'colab' (Standalone compute / batch) vs 'eval' (Exam / Test Cases)
  const [executionMode, setExecutionMode] = useState<'colab' | 'eval'>('colab');

  // Workload parameters
  const [workloadType, setWorkloadType] = useState('gpu_intensive');
  const [cpuMilli, setCpuMilli] = useState(2000); // 2 vCPU cores (Colab standard)
  const [ramMib, setRamMib] = useState(4096);    // 4 GB RAM (Colab standard)
  const [vramMib, setVramMib] = useState(0);     // GPU VRAM
  const [timeLimitS, setTimeLimitS] = useState(60); // 60s default timeout
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(1);
  const [selectedLabSessionId, setSelectedLabSessionId] = useState<number | null>(null);
  const [payloadMode, setPayloadMode] = useState<'script' | 'command'>('script');
  
  const [sourceCode, setSourceCode] = useState(DEFAULT_COLAB_STRESS_SCRIPT);
  const [command, setCommand] = useState(
    'python3 -c "import time, math; print(\'Starting compute workload...\'); t0 = time.time(); [math.sqrt(i) for i in range(2_000_000)]; time.sleep(5); print(f\'Completed in {time.time()-t0:.2f}s\')"'
  );

  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    api.listProblems().then(setProblems).catch(console.error);
    api.listLabSessions().then(setLabSessions).catch(console.error);
  }, []);

  // Switch between Colab mode and Evaluation mode
  const handleModeSwitch = (mode: 'colab' | 'eval') => {
    setExecutionMode(mode);
    if (mode === 'colab') {
      setWorkloadType('gpu_intensive');
      setCpuMilli(2000);
      setRamMib(4096);
      setVramMib(0);
      setTimeLimitS(60);
      setSourceCode(DEFAULT_COLAB_STRESS_SCRIPT);
    } else {
      setWorkloadType('code_eval');
      setCpuMilli(1000);
      setRamMib(512);
      setVramMib(0);
      setTimeLimitS(5);
      setSourceCode(DEFAULT_CODE_EVAL_SOLUTION);
    }
  };

  const handleTypeChange = (type: string) => {
    setWorkloadType(type);
    if (type === 'gpu_intensive') {
      setCpuMilli(2000);
      setRamMib(4096);
      setVramMib(0);
      setTimeLimitS(60);
      setSourceCode(DEFAULT_COLAB_STRESS_SCRIPT);
    } else if (type === 'cpu_intensive') {
      setCpuMilli(2000);
      setRamMib(2048);
      setVramMib(0);
      setTimeLimitS(60);
      setCommand(
        'python3 -c "import time, math; print(\'Starting CPU compute workload...\'); t0 = time.time(); [math.sqrt(i) for i in range(3_000_000)]; print(f\'Completed in {time.time()-t0:.2f}s\')"'
      );
    } else if (type === 'memory_intensive') {
      setCpuMilli(2000);
      setRamMib(4096);
      setVramMib(0);
      setTimeLimitS(60);
      setCommand(
        'python3 -c "import time; print(\'Allocating memory buffer...\'); data = bytearray(512 * 1024 * 1024); time.sleep(4); print(\'Memory analytics workload completed\')"'
      );
    } else if (type === 'mixed') {
      setCpuMilli(4000);
      setRamMib(8192);
      setVramMib(0);
      setTimeLimitS(120);
      setCommand('python3 -c "import time; print(\'Heterogeneous mixed workload...\'); time.sleep(6); print(\'Workload finished\')"');
    }
  };

  const handleCopyScript = () => {
    navigator.clipboard.writeText(sourceCode);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload: any = {
        workload_type: executionMode === 'eval' ? 'code_eval' : workloadType,
        cpu_milli: cpuMilli,
        ram_mib: ramMib,
        vram_mib: vramMib,
        time_limit_s: timeLimitS,
        lab_session_id: selectedLabSessionId,
      };

      if (executionMode === 'eval') {
        payload.problem_id = selectedProblemId;
        payload.source_code = sourceCode;
      } else {
        payload.problem_id = null; // Strictly null: Standalone Colab execution, NO test cases!
        if (payloadMode === 'script') {
          payload.source_code = sourceCode;
        } else {
          payload.command = command;
        }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="glass-card max-w-2xl w-full max-h-[94vh] flex flex-col overflow-hidden border border-white/15 dark:border-white/15 border-slate-300 shadow-2xl">
        
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/10 dark:border-white/10 border-slate-200 flex items-center justify-between bg-slate-900/70 dark:bg-slate-900/70 bg-slate-100">
          <div>
            <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-lg flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-400" />
              <span>Submit Computing Workload</span>
            </h2>
            <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
              Dispatch workload to E2 Scheduling Queue & E3 Resource Allocator
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="p-1.5 rounded-lg text-slate-400 hover:text-white dark:hover:text-white hover:text-slate-900 hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top-Level Mode Selector Tabs */}
        <div className="px-6 pt-4 pb-2 bg-slate-950/40 border-b border-white/5 flex gap-2">
          <button
            type="button"
            onClick={() => handleModeSwitch('colab')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              executionMode === 'colab'
                ? 'bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                : 'bg-white/5 text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Zap className="w-4 h-4 text-amber-400" />
            <span>Google Colab Standalone Compute</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-mono">
              No Test Cases
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('eval')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              executionMode === 'eval'
                ? 'bg-gradient-to-r from-sky-500/20 to-blue-500/20 text-sky-300 border border-sky-500/40 shadow-sm'
                : 'bg-white/5 text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <BookOpen className="w-4 h-4 text-sky-400" />
            <span>Problem / Exam Evaluation</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-sky-500/20 text-sky-300 font-mono">
              Evaluated
            </span>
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

          {/* Mode Context Banner */}
          {executionMode === 'colab' ? (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 dark:text-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
              <Zap className="w-4 h-4 flex-shrink-0 mt-0.5 text-amber-400" />
              <div className="space-y-1">
                <div className="font-semibold text-amber-300">Google Colab Style Standalone Execution:</div>
                <div className="text-[11px] opacity-90 leading-relaxed">
                  Executes pure Python/PyTorch scripts, deep neural nets, or multi-core benchmarks directly inside the server sandbox. <strong>Does not require test cases or problem IDs.</strong> Captured terminal stdout and stderr stream directly to the monitoring log.
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-sky-200 dark:text-sky-200 text-sky-900 text-xs flex items-start gap-2.5">
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-sky-400" />
              <div className="space-y-1">
                <div className="font-semibold text-sky-300">Competitive Programming Sandbox Evaluation:</div>
                <div className="text-[11px] opacity-90 leading-relaxed">
                  Compiles and evaluates student solution code against hidden test cases. Outputs verdict (<span className="text-emerald-400 font-semibold">Accepted</span>, <span className="text-rose-400 font-semibold">Wrong Answer</span>, or <span className="text-amber-400 font-semibold">TLE</span>).
                </div>
              </div>
            </div>
          )}

          {/* Colab Workload Sub-Categories */}
          {executionMode === 'colab' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700 mb-2">
                Workload Acceleration Class
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'gpu_intensive', label: 'GPU Accelerated', desc: 'PyTorch / CUDA GEMM' },
                  { id: 'cpu_intensive', label: 'CPU Bound', desc: 'Multi-Core Compute' },
                  { id: 'memory_intensive', label: 'RAM Intensive', desc: 'In-Memory Analytics' },
                  { id: 'mixed', label: 'Heterogeneous', desc: 'CPU + GPU Pipeline' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleTypeChange(t.id)}
                    className={`p-2.5 text-xs font-medium rounded-xl border transition-all text-left flex flex-col justify-between ${
                      workloadType === t.id
                        ? 'bg-amber-500/20 text-amber-300 dark:text-amber-300 text-amber-900 border-amber-500/50 shadow-md ring-1 ring-amber-500/30'
                        : 'bg-slate-900/40 dark:bg-slate-900/40 bg-white text-slate-400 dark:text-slate-400 text-slate-600 border-white/10 dark:border-white/10 border-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="font-bold block">{t.label}</span>
                    <span className="text-[10px] opacity-75">{t.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Problem & Session Selector (ONLY in Problem Eval Mode) */}
          {executionMode === 'eval' && (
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

          {/* Resource Allocations (Google Colab Specifications) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700">
                Resource Allocations Requested (Google Colab Standards)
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
                    <Cpu className="w-4 h-4 text-cyan-400" /> CPU vCores
                  </span>
                  <span className="text-xs font-mono font-bold text-cyan-400">
                    {(cpuMilli / 1000).toFixed(1)} Cores ({cpuMilli} mCPU)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { m: 1000, label: '1 Core' },
                    { m: 2000, label: '2 Cores (Colab)' },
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
                    {ramMib >= 1024 ? `${(ramMib / 1024).toFixed(1)} GB` : `${ramMib} MiB`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { m: 2048, label: '2 GB' },
                    { m: 4096, label: '4 GB (Colab)' },
                    { m: 8192, label: '8 GB' },
                    { m: 12288, label: '12 GB' },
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
                  <span className="text-xs font-mono font-bold text-amber-400">
                    {vramMib > 0 ? `${(vramMib / 1024).toFixed(1)} GB (${vramMib}M)` : '0 MiB (Host CPU)'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[
                    { m: 0, label: 'None' },
                    { m: 4096, label: '4 GB' },
                    { m: 8192, label: '8 GB' },
                    { m: 14745, label: '15 GB (T4)' },
                  ].map((preset) => (
                    <button
                      key={preset.m}
                      type="button"
                      onClick={() => setVramMib(preset.m)}
                      className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                        vramMib === preset.m
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                          : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Execution Timeout Guard (Anti-Starvation / Infinite Loop Guard) */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-400" /> Execution Timeout
                  </span>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    {timeLimitS >= 60 ? `${timeLimitS / 60}m (${timeLimitS}s)` : `${timeLimitS}s`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {executionMode === 'colab' ? (
                    [
                      { s: 30, label: '30s' },
                      { s: 60, label: '1 min' },
                      { s: 120, label: '2 min' },
                      { s: 300, label: '5 min' },
                      { s: 600, label: '10 min' },
                    ].map((t) => (
                      <button
                        key={t.s}
                        type="button"
                        onClick={() => setTimeLimitS(t.s)}
                        className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                          timeLimitS === t.s
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold'
                            : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))
                  ) : (
                    [
                      { s: 2, label: '2s' },
                      { s: 5, label: '5s' },
                      { s: 10, label: '10s' },
                      { s: 15, label: '15s' },
                    ].map((t) => (
                      <button
                        key={t.s}
                        type="button"
                        onClick={() => setTimeLimitS(t.s)}
                        className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                          timeLimitS === t.s
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold'
                            : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Anti-Starvation & Deadlock Protection Banner */}
            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-white/5 text-[11px] text-slate-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <span>
                <strong>Anti-Starvation & Deadlock Protected:</strong> E2 boosts queue aging jobs waiting &gt;60s (BR-10). Runaway/infinite tasks are cleanly terminated at the timeout limit, guaranteeing resources are never held hostage.
              </span>
            </div>
          </div>

          {/* Payload Code Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 flex items-center gap-1.5">
                <Code className="w-4 h-4 text-sky-400" />
                <span>
                  {executionMode === 'colab' ? 'Workload Python Script (Pure Compute Payload)' : 'Solution Source Code (C / Python)'}
                </span>
              </label>

              {executionMode === 'colab' && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 transition-colors"
                  >
                    {copiedScript ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedScript ? 'Copied!' : 'Copy Script'}</span>
                  </button>
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/40 border border-white/10 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setPayloadMode('script')}
                      className={`px-2 py-0.5 rounded ${
                        payloadMode === 'script' ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Python Script (.py)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayloadMode('command')}
                      className={`px-2 py-0.5 rounded ${
                        payloadMode === 'command' ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      CLI Command
                    </button>
                  </div>
                </div>
              )}
            </div>

            {payloadMode === 'script' || executionMode === 'eval' ? (
              <div>
                <textarea
                  rows={8}
                  value={sourceCode}
                  onChange={(e) => setSourceCode(e.target.value)}
                  className="glass-input w-full font-mono text-xs leading-relaxed text-slate-200"
                  placeholder={
                    executionMode === 'colab'
                      ? '# Paste your pure compute Python/PyTorch script here (no network or login calls needed inside the sandbox)...'
                      : '// Write C or Python solution code...'
                  }
                />
                {executionMode === 'colab' && (
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                    <span>Executes directly in server sandbox: <code>storage/runs/cro_worker_*</code></span>
                    <span className="text-amber-400">✓ No test cases required</span>
                  </div>
                )}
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

          {/* Client Laptop Remote Submission Instructions */}
          {executionMode === 'colab' && (
            <div className="p-3 rounded-xl bg-slate-900/60 border border-white/10 text-[11px] text-slate-300 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                <span>Submit from another laptop (Client Terminal):</span>
              </div>
              <div className="font-mono text-[10px] bg-black/40 p-2 rounded-lg text-cyan-300 overflow-x-auto select-all">
                python scripts/client_simulator.py --server http://192.168.29.184:8000 --type gpu_intensive --time-limit 60
              </div>
              <div className="text-[10px] text-slate-400">
                Or click <strong>"Dispatch Workload to Cluster"</strong> below to run immediately from this browser!
              </div>
            </div>
          )}

          {/* Action Buttons */}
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