import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../services/api';
import { CodeEditor } from '../../components/common/CodeEditor';
import { ProblemSummary, ProblemDetail, JobDetail, LabSessionItem } from '../../types';
import { formatClientIp } from '../../utils/formatters';
import {
  Play,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Terminal,
  Code2,
  Copy,
  Check,
  RotateCcw,
  BookOpen,
  Send,
  Zap,
  Sparkles,
  Server,
  Loader2
} from 'lucide-react';

// =====================================================================
// ROBUST STARTER TEMPLATES WITH EDGE-CASE & COLAB COMPUTE HANDLING
// =====================================================================

const TEMPLATE_PYTHON = `# Python 3 - Standard Solution & Runner
# Reads two space-separated integers from standard input and prints their sum.
import sys

def main():
    raw = sys.stdin.read().split()
    if not raw:
        print(0)
        return
    if len(raw) == 1:
        print(int(raw[0]))
        return

    # Standard Addition Problem
    a = int(raw[0])
    b = int(raw[1])
    print(a + b)

if __name__ == '__main__':
    main()
`;

const TEMPLATE_COLAB = `# Google Colab Hardware & PyTorch Compute Engine
# Autonomous execution in isolated sandbox (no test cases needed)
import sys, time, os, socket

print("=" * 65)
print("==> [CRO SANDBOX] GOOGLE COLAB COMPUTE WORKLOAD ENGINE")
print("=" * 65)

# 1. Hardware & Environment Inspection
print(f"[Runtime] Python: {sys.version.split()[0]} | Platform: {sys.platform}")
print(f"[Execution Node] Server Host: {socket.gethostname()} | Worker OS PID: {os.getpid()}")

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
    print(f"[PyTorch] Fallback ({e}), utilizing standard NumPy/Math engine")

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
print("=" * 65)
`;

const TEMPLATE_C = `// C (GCC 15.1) - Standard Solution & Runner
// Reads two space-separated integers from standard input and prints their sum.
#include <stdio.h>
#include <stdlib.h>

int main() {
    int a, b;
    int count = scanf("%d %d", &a, &b);

    if (count == 2) {
        printf("%d\\n", a + b);
    } else if (count == 1) {
        printf("%d\\n", a);
    } else {
        printf("0\\n");
    }

    return 0;
}
`;

const TEMPLATE_CPP = `#include <iostream>
#define ll long long
using namespace std;
int main(void) {
    ios::sync_with_stdio(false);
    cin.tie(NULL);
   /*code*/
    return 0;
}
`;

const TEMPLATE_JAVA = `// Java (OpenJDK 25) - Standard Solution & Runner
// Reads two space-separated integers from standard input and prints their sum.
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextInt()) {
            int a = sc.nextInt();
            if (sc.hasNextInt()) {
                int b = sc.nextInt();
                System.out.println(a + b);
            } else {
                System.out.println(a);
            }
        } else {
            System.out.println(0);
        }
    }
}
`;

type SelectedLanguage = 'python' | 'colab' | 'c' | 'cpp' | 'java';

export const CodeArenaPage: React.FC = () => {
  // Mode: 'custom' (Freeform custom input runner) vs 'problem' (Lab evaluation)
  const [mode, setMode] = useState<'custom' | 'problem'>('custom');
  const [language, setLanguage] = useState<SelectedLanguage>('python');
  
  // Theme state synced with documentElement class (Light vs Dark)
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return true;
  });

  const [sourceCode, setSourceCode] = useState<string>(TEMPLATE_PYTHON);
  const [customInput, setCustomInput] = useState<string>('15 25');
  const [timeoutSeconds, setTimeoutSeconds] = useState<number>(10);

  // Problems & Active Lab Sessions
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(null);
  const [selectedProblem, setSelectedProblem] = useState<ProblemDetail | null>(null);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [selectedLabSessionId, setSelectedLabSessionId] = useState<number | null>(null);

  // Execution state
  const [executing, setExecuting] = useState(false);
  const [jobDetail, setJobDetail] = useState<JobDetail | null>(null);
  const [consoleTab, setConsoleTab] = useState<'output' | 'error' | 'testcases'>('output');
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [submitAckMsg, setSubmitAckMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!submitAckMsg) return;
    const t = setTimeout(() => setSubmitAckMsg(null), 4000);
    return () => clearTimeout(t);
  }, [submitAckMsg]);

  // Synchronize with global theme changes triggered from Navbar
  useEffect(() => {
    const checkTheme = () => {
      const activeDark = document.documentElement.classList.contains('dark');
      setIsDark(activeDark);
    };

    checkTheme();

    const observer = new MutationObserver(() => {
      checkTheme();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => observer.disconnect();
  }, []);


  const refreshActiveLabSessions = () => {
    api.listLabSessions().then((sessions) => {
      const active = sessions.filter((s) => s.is_active && s.kind === 'lab');
      setLabSessions(active);
      setSelectedLabSessionId((prev) => {
        if (prev && active.some((s) => s.lab_session_id === prev)) {
          return prev;
        }
        return active.length > 0 ? active[0].lab_session_id : null;
      });
    }).catch(console.error);
  };

  const selectedLabSession = useMemo(
    () => labSessions.find((s) => s.lab_session_id === selectedLabSessionId) || null,
    [labSessions, selectedLabSessionId]
  );

  // Strict per-session problem list for Code Arena's Lab Session dropdown
  const sessionProblems = useMemo<ProblemSummary[]>(() => {
    if (!selectedLabSession) return [];
    if (selectedLabSession.assigned_problems && selectedLabSession.assigned_problems.length > 0) {
      return selectedLabSession.assigned_problems.map((ap) => {
        const full = problems.find((p) => p.problem_id === ap.problem_id);
        return (
          full || {
            problem_id: ap.problem_id,
            created_by: '',
            title: ap.title,
            description: '',
            time_limit_ms: ap.time_limit_ms,
            memory_limit_mib: ap.memory_limit_mib,
            created_at: new Date().toISOString(),
          }
        );
      });
    }
    if (selectedLabSession.problem_ids && selectedLabSession.problem_ids.length > 0) {
      const orderMap = new Map<number, number>(
        selectedLabSession.problem_ids.map((id, idx) => [id, idx])
      );
      return problems
        .filter((p) => orderMap.has(p.problem_id))
        .sort((a, b) => (orderMap.get(a.problem_id) ?? 0) - (orderMap.get(b.problem_id) ?? 0));
    }
    return [];
  }, [selectedLabSession, problems]);

  useEffect(() => {
    api.listProblems().then((list) => {
      setProblems(list);
    }).catch(console.error);

    refreshActiveLabSessions();
  }, []);

  useEffect(() => {
    if (mode === 'problem') {
      refreshActiveLabSessions();
    }
  }, [mode]);

  useEffect(() => {
    if (mode !== 'problem') return;
    if (sessionProblems.length === 0) {
      setSelectedProblemId(null);
      setSelectedProblem(null);
      return;
    }
    if (!selectedProblemId || !sessionProblems.some((p) => p.problem_id === selectedProblemId)) {
      setSelectedProblemId(sessionProblems[0].problem_id);
    }
  }, [mode, selectedLabSessionId, sessionProblems, selectedProblemId]);

  useEffect(() => {
    if (mode === 'problem' && selectedProblemId) {
      api.getProblem(selectedProblemId, selectedLabSessionId ?? undefined).then(setSelectedProblem).catch(console.error);
    } else if (!selectedProblemId || mode !== 'problem') {
      setSelectedProblem(null);
    }
  }, [mode, selectedProblemId, selectedLabSessionId]);

  const getTemplateFor = (lang: SelectedLanguage) => {
    switch (lang) {
      case 'colab': return TEMPLATE_COLAB;
      case 'c': return TEMPLATE_C;
      case 'cpp': return TEMPLATE_CPP;
      case 'java': return TEMPLATE_JAVA;
      default: return TEMPLATE_PYTHON;
    }
  };

  const handleLanguageSwitch = (newLang: SelectedLanguage) => {
    setLanguage(newLang);
    setSourceCode(getTemplateFor(newLang));

    // Custom runtime limit selector is only for ML/Colab; standard languages use common 10s limit
    if (newLang === 'colab') {
      setTimeoutSeconds(60);
      setMode('custom');
    } else {
      setTimeoutSeconds(10);
    }
  };

  const handleResetCode = () => {
    if (confirm(`Reset ${language.toUpperCase()} code to default template?`)) {
      setSourceCode(getTemplateFor(language));
    }
  };

  const pollJobExecution = async (jobId: number, maxWaitSeconds: number) => {
    const maxTries = Math.max(100, Math.ceil((maxWaitSeconds * 1000) / 400) + 15);
    let tries = 0;

    const interval = setInterval(async () => {
      tries++;
      try {
        const detail = await api.getJobDetail(jobId);
        setJobDetail(detail);

        if (['completed', 'failed', 'released', 'cancelled'].includes(detail.state)) {
          clearInterval(interval);
          setExecuting(false);
          const latestAttempt = detail.attempts?.[detail.attempts.length - 1];
          if (latestAttempt?.stderr && !latestAttempt.stdout) {
            setConsoleTab('error');
          } else if (mode === 'problem' && latestAttempt?.test_results?.length) {
            setConsoleTab('testcases');
          } else {
            setConsoleTab('output');
          }
        }
      } catch (err) {
        console.error('Error polling job:', err);
      }

      if (tries >= maxTries) {
        clearInterval(interval);
        setExecuting(false);
      }
    }, 400);
  };

  const handleExecute = async (isSubmission: boolean) => {
    const isColab = language === 'colab';
    if (mode === 'problem' && (labSessions.length === 0 || !selectedLabSessionId)) {
      setSubmitAckMsg('No active lab session found. Switch to Normal Run to execute custom code.');
      return;
    }
    if (mode === 'problem' && isSubmission && !selectedProblemId) {
      setSubmitAckMsg('No problem is assigned to the selected lab session.');
      return;
    }

    setExecuting(true);
    setJobDetail(null);

    const effTimeout = isColab ? timeoutSeconds : 10;

    try {
      const payload: any = {
        workload_type: isColab ? 'gpu_intensive' : 'code_eval',
        cpu_milli: isColab ? 2000 : 1000,
        ram_mib: isColab ? 4096 : 512,
        vram_mib: 0,
        time_limit_s: effTimeout,
        language: isColab ? 'python' : language,
        source_code: sourceCode,
      };

      if (isSubmission && mode === 'problem' && selectedProblemId && !isColab) {
        payload.problem_id = selectedProblemId;
        payload.lab_session_id = selectedLabSessionId;
      } else {
        payload.problem_id = null;
        if (mode === 'problem' && selectedLabSessionId) {
          payload.lab_session_id = selectedLabSessionId;
        }
        if (!isColab) {
          payload.custom_input = customInput;
        }
      }

      const res = await api.submitJob(payload);
      setSubmitAckMsg(`Job #${res.job_id} submitted (${res.state}). Executing in sandbox...`);
      pollJobExecution(res.job_id, effTimeout);
    } catch (err: any) {
      setSubmitAckMsg(`Submission failed: ${err.message || err}`);
      setExecuting(false);
    }
  };

  const latestAttempt = jobDetail?.attempts?.[jobDetail.attempts.length - 1];
  const stdoutOutput = latestAttempt?.stdout || '';
  const stderrOutput = latestAttempt?.stderr || '';
  const testResults = latestAttempt?.test_results || [];

  const hasInsufficientInputDiagnostic = stderrOutput.includes('Insufficient Input Detected');

  const handleCopyOutput = () => {
    navigator.clipboard.writeText(stdoutOutput);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      
      {/* Top Header Bar */}
      <div className="glass-card p-4 sm:p-5 border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm bg-white dark:bg-slate-900/60 transition-colors">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-cyan-500 via-sky-600 to-indigo-600 flex items-center justify-center shadow-md shadow-cyan-500/20 text-white">
            <Code2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Interactive Code Arena
              </h1>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20">
                Multi-Engine Runner
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Python 3 • Google Colab (PyTorch) • C (GCC 15) • C++ (G++ 15) • Java 25
            </p>
          </div>
        </div>

        {/* Mode Toggle Controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => { setMode('custom'); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                mode === 'custom'
                  ? 'bg-gradient-to-r from-cyan-500 to-sky-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Normal Run</span>
            </button>

            <button
              type="button"
              disabled={language === 'colab'}
              onClick={() => setMode('problem')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                mode === 'problem'
                  ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md'
                  : language === 'colab'
                  ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
              title={language === 'colab' ? 'Colab workloads run in autonomous compute mode' : 'Submit during an active lab session'}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Lab Session</span>
            </button>
          </div>
        </div>
      </div>

      {submitAckMsg && (
        <div className="p-3 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-800 dark:text-sky-200 text-xs font-medium flex items-center justify-between gap-2">
          <span>{submitAckMsg}</span>
          <button type="button" onClick={() => setSubmitAckMsg(null)} className="text-[11px] underline">Dismiss</button>
        </div>
      )}

      {/* Problem Selection & Details Banner (Only in Problem Mode) */}
      {mode === 'problem' && (
        <div className="glass-card p-4 space-y-3 border border-sky-500/20 bg-sky-500/5 transition-all">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Lab Problem:</label>
                <select
                  value={selectedProblemId || ''}
                  onChange={(e) => setSelectedProblemId(e.target.value ? Number(e.target.value) : null)}
                  disabled={sessionProblems.length === 0}
                  className="glass-input text-xs font-medium py-1 px-2.5 disabled:opacity-60"
                >
                  {sessionProblems.length === 0 ? (
                    <option value="" className="bg-slate-900 text-slate-300">
                      {labSessions.length === 0 ? 'No Active Lab Session' : 'No Problems Assigned'}
                    </option>
                  ) : (
                    sessionProblems.map((p) => (
                      <option key={p.problem_id} value={p.problem_id} className="bg-slate-900 text-white">
                        #{p.problem_id} - {p.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Active Lab Session:
                </label>
                <select
                  value={selectedLabSessionId || ''}
                  onChange={(e) => setSelectedLabSessionId(e.target.value ? Number(e.target.value) : null)}
                  className="glass-input text-xs font-medium py-1 px-2.5"
                >
                  {labSessions.length === 0 ? (
                    <option value="" className="bg-slate-900 text-slate-300">
                      No Active Lab Session
                    </option>
                  ) : (
                    labSessions.map((s) => (
                      <option key={s.lab_session_id} value={s.lab_session_id} className="bg-slate-900 text-white">
                        {s.title} ({s.kind.toUpperCase()} • Class {s.kind === 'exam' ? 1 : 2})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {labSessions.length > 0 && sessionProblems.length === 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs text-amber-900 dark:text-amber-200 font-medium">
              No programming problems were selected for this lab session. Switch to <strong>Normal Run</strong> to run custom code, or ask your faculty to assign problems to this session.
            </div>
          )}

          {selectedProblem && (
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-sky-500/20 text-sky-700 dark:text-sky-400 border border-sky-500/30">
                  {selectedProblem.time_limit_ms} ms Limit
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-purple-500/20 text-purple-700 dark:text-purple-400 border border-purple-500/30">
                  {selectedProblem.memory_limit_mib} MB RAM
                </span>
              </div>
            )}
          </div>

          {labSessions.length === 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs text-amber-900 dark:text-amber-200 font-medium">
              No active lab session right now. Lab Session runs &amp; submissions are disabled until a faculty opens a session; switch to <strong>Normal Run</strong> to run regular code.
            </div>
          )}

          {labSessions.length > 0 && sessionProblems.length === 0 && (
            <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs text-amber-900 dark:text-amber-200 font-medium">
              No programming problems were selected for this lab session. Switch to <strong>Normal Run</strong> to run custom code, or ask your faculty to assign problems to this session.
            </div>
          )}

          {selectedProblem && (
            <div className="mt-2 space-y-2">
              <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed font-sans">
                {selectedProblem.description}
              </p>
              {selectedProblem.test_cases && selectedProblem.test_cases.some((tc) => tc.is_sample) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                  {selectedProblem.test_cases.filter((tc) => tc.is_sample).map((tc, i) => (
                    <div key={tc.case_no} className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10 text-[11px] font-mono">
                      <div className="text-sky-700 dark:text-sky-400 font-semibold mb-1">Sample Case #{i + 1}</div>
                      <div className="text-slate-600 dark:text-slate-400">Input: <span className="text-slate-900 dark:text-slate-200">{tc.sample_input?.trim() || '<empty>'}</span></div>
                      <div className="text-slate-600 dark:text-slate-400">Expected: <span className="text-emerald-700 dark:text-emerald-300">{tc.sample_output?.trim() || '<empty>'}</span></div>
                    </div>
                  ))}
                </div>
              )}
              {selectedProblem.private_cases_locked && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300">
                  Private test cases unlock automatically once linked lab exams finish.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Workspace Grid (Editor on Left, Console on Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Left Column: Editor & Inputs (7 Columns) */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* Language Selector Bar & Controls */}
          <div className="glass-card p-3 flex flex-wrap items-center justify-between gap-3 border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/40 transition-colors">
            {/* 5 Language / Preset Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'python', label: 'Python 3', icon: 'py' },
                { id: 'colab', label: 'Google Colab (PyTorch)', icon: 'ml' },
                { id: 'c', label: 'C (GCC)', icon: 'c' },
                { id: 'cpp', label: 'C++ (G++)', icon: 'cpp' },
                { id: 'java', label: 'Java 25', icon: 'java' },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => handleLanguageSwitch(l.id as SelectedLanguage)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all flex items-center gap-1.5 ${
                    language === l.id
                      ? l.id === 'colab'
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 font-bold shadow-sm'
                        : 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40 font-bold shadow-sm'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                  }`}
                >
                  <span className="text-[10px] uppercase opacity-75 font-bold">[{l.icon}]</span>
                  <span>{l.label}</span>
                </button>
              ))}
            </div>

            {/* Timeout (ML-only selector) & Reset Controls */}
            <div className="flex items-center gap-2">
              {language === 'colab' ? (
                <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <Clock className="w-3 h-3 text-emerald-500" />
                  <select
                    value={timeoutSeconds}
                    onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                    className="bg-slate-100 dark:bg-black/30 border border-slate-200 dark:border-white/10 rounded px-1.5 py-0.5 text-xs text-emerald-700 dark:text-emerald-400 font-bold"
                    title="ML Execution timeout limit"
                  >
                    <option value={30}>30s</option>
                    <option value={60}>60s</option>
                    <option value={120}>120s</option>
                  </select>
                </div>
              ) : (
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-500" />
                  10s limit
                </span>
              )}

              <button
                type="button"
                onClick={handleResetCode}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
                title="Reset to default starter template"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* VS Code Dark+ Editor Canvas */}
          <div className="rounded-xl overflow-hidden border border-slate-700 bg-[#1E1E1E] shadow-lg">
            <div className="px-4 py-2 border-b border-[#2D2D2D] bg-[#252526] text-[#E2E8F0] flex items-center justify-between text-[11px] font-mono">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#F8FAFC]">
                  {language === 'colab' ? 'colab_kernel.py' : language === 'python' ? 'Solution.py' : language === 'c' ? 'solution.c' : language === 'cpp' ? 'solution.cpp' : 'Main.java'}
                </span>
                {language === 'colab' && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-[#FCD34D] font-mono">
                    PyTorch / Hardware Stress
                  </span>
                )}
              </div>
            </div>

            <CodeEditor
              value={sourceCode}
              onChange={setSourceCode}
              language={language}
              rows={15}
              className="border-0 rounded-none"
              placeholder="// Write your code here..."
            />
          </div>

          {/* Standard Stdin Input Box (Hidden when in Colab mode as Colab runs autonomously) */}
          {language !== 'colab' ? (
            <div className="glass-card p-4 space-y-2 border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/40">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 font-mono">
                  <Terminal className="w-3.5 h-3.5 text-amber-500" />
                  <span>Custom Input (stdin)</span>
                </label>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  Piped to standard input
                </span>
              </div>

              <textarea
                rows={3}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                className="glass-input w-full font-mono text-xs text-amber-700 dark:text-amber-400 font-semibold"
                placeholder="Enter space-separated inputs (e.g. '15 25' or '42'). Tests 0, 1, or multiple inputs."
              />
            </div>
          ) : (
            <div className="glass-card p-3 border border-amber-500/20 bg-amber-500/5 flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <Sparkles className="w-4 h-4 text-amber-500 flex-shrink-0" />
                <span>Colab Mode: Direct hardware computation. No test cases or stdin inputs required.</span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">2 Cores • 4 GB RAM</span>
            </div>
          )}

          {/* Action Bar */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-cyan-500" />
              <span>
                {language === 'colab'
                  ? 'Resource: 2.0 Cores • 4096 MB RAM'
                  : mode === 'problem' && selectedLabSession
                  ? `Session Pool: ${((selectedLabSession.cpu_milli ?? 1000) / 1000).toFixed(1)}c • ${selectedLabSession.ram_mib ?? 256} MiB (Per-Job: ${selectedLabSession.per_job_cpu_milli ?? 500}m / ${selectedLabSession.per_job_ram_mib ?? 128} MiB)`
                  : 'Resource: 1.0 Core • 512 MB RAM'}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleExecute(false)}
                disabled={executing || (mode === 'problem' && (labSessions.length === 0 || !selectedLabSessionId))}
                className="tactile-btn tactile-btn-secondary px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className={`w-3.5 h-3.5 text-emerald-500 ${executing ? 'animate-spin' : ''}`} />
                <span>{executing ? 'Running Sandbox...' : language === 'colab' ? 'Run Colab Compute' : 'Run Code'}</span>
              </button>

              {mode === 'problem' && language !== 'colab' && (
                <button
                  type="button"
                  onClick={() => handleExecute(true)}
                  disabled={executing || labSessions.length === 0 || !selectedLabSessionId || !selectedProblemId}
                  className="tactile-btn tactile-btn-primary px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-lg shadow-sky-500/20 transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Submit Solution</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Console / Execution Output (Adapts to Light / Dark Mode) */}
        <div className="lg:col-span-5 space-y-4">
          <div className={`flex flex-col h-full min-h-[540px] rounded-2xl border shadow-xl overflow-hidden transition-all ${
            isDark 
              ? 'border-white/10 bg-slate-900/60' 
              : 'border-slate-200 bg-white'
          }`}>
            
            {/* Console Header Tabs */}
            <div className={`p-3 border-b flex items-center justify-between gap-2 transition-colors ${
              isDark 
                ? 'bg-slate-950/80 border-white/10' 
                : 'bg-slate-100 border-slate-200'
            }`}>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConsoleTab('output')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    consoleTab === 'output'
                      ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40 font-bold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Output (stdout)
                </button>

                {stderrOutput && (
                  <button
                    type="button"
                    onClick={() => setConsoleTab('error')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                      consoleTab === 'error'
                        ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40 font-bold'
                        : 'text-rose-500 hover:text-rose-700 dark:hover:text-rose-300'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>Error Log</span>
                  </button>
                )}

                {testResults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConsoleTab('testcases')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                      consoleTab === 'testcases'
                        ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/40 font-bold'
                        : 'text-sky-600 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-300'
                    }`}
                  >
                    <span>Testcases ({testResults.filter(t => t.verdict === 'Accepted').length}/{testResults.length})</span>
                  </button>
                )}
              </div>

              {stdoutOutput && (
                <button
                  type="button"
                  onClick={handleCopyOutput}
                  className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                  title="Copy output"
                >
                  {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            {/* Verdict & Metrics Bar */}
            {jobDetail && (() => {
              const isTerminal = ['completed', 'failed', 'released', 'cancelled'].includes(jobDetail.state);
              const isRunning = executing || !isTerminal;

              if (isRunning) {
                return (
                  <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-mono transition-colors bg-sky-500/10 text-sky-700 dark:text-sky-300 border-b-sky-500/20">
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                      <span className="font-bold text-sm">
                        {jobDetail.state === 'running' 
                          ? 'Compiling & Running...' 
                          : jobDetail.state === 'admitted'
                          ? 'Admitted (Allocating Resources)...'
                          : `Orchestrating (${jobDetail.state})...`}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] opacity-90">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>Job #{jobDetail.job_id}</span>
                      </span>
                      <span>Need Class {jobDetail.need_class ?? 2}</span>
                    </div>
                  </div>
                );
              }

              if (!latestAttempt) {
                if (jobDetail.state === 'failed') {
                  return (
                    <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-mono transition-colors bg-rose-500/10 text-rose-700 dark:text-rose-300 border-b-rose-500/20">
                      <div className="flex items-center gap-2">
                        <XCircle className="w-4 h-4 text-rose-500" />
                        <span className="font-bold text-sm">Execution Failed</span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] opacity-90">
                        <span>Job #{jobDetail.job_id}</span>
                      </div>
                    </div>
                  );
                }
                return null;
              }

              const isAccepted = latestAttempt.verdict === 'Accepted';
              const isCompletedOk = !latestAttempt.verdict && (jobDetail.state === 'completed' || jobDetail.state === 'released') && (latestAttempt.end_reason === 'completed' || !latestAttempt.end_reason);
              const isSuccess = isAccepted || isCompletedOk;
              const isWrong = latestAttempt.verdict === 'Wrong Answer';
              const isTimeout = latestAttempt.verdict === 'Time Limit Exceeded' || latestAttempt.end_reason === 'timeout';

              return (
                <div className={`p-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-mono transition-colors ${
                  isSuccess
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-b-emerald-500/20'
                    : isWrong
                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-b-amber-500/20'
                    : isTimeout
                    ? 'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-b-orange-500/20'
                    : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-b-rose-500/20'
                }`}>
                  <div className="flex items-center gap-2">
                    {isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : isWrong ? (
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    ) : isTimeout ? (
                      <Clock className="w-4 h-4 text-orange-500" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500" />
                    )}
                    <span className="font-bold text-sm">
                      {isTimeout
                        ? 'Time Limit Exceeded'
                        : latestAttempt.verdict || (isSuccess ? 'Completed Successfully' : 'Execution Failed')}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] opacity-90">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>Job #{jobDetail.job_id}</span>
                    </span>
                    <span>Exit: {latestAttempt.end_reason || 'ok'}</span>
                  </div>
                </div>
              );
            })()}

            {/* Infinite Loop / Timeout Diagnostic Banner */}
            {(latestAttempt?.verdict === 'Time Limit Exceeded' || latestAttempt?.end_reason === 'timeout') && (
              <div className="p-3 bg-orange-500/15 border-b border-orange-500/30 text-orange-800 dark:text-orange-300 text-xs flex items-start gap-2">
                <Clock className="w-4 h-4 text-orange-500 flex-shrink-0 mt-0.5" />
                <div>
                  <strong>Infinite Loop / Time Limit Exceeded:</strong> Program entered an infinite loop or exceeded declared execution time limit. Process was terminated cleanly by the sandbox supervisor without crashing worker services.
                </div>
              </div>
            )}

            {/* Edge Case Diagnostic Banner */}
            {hasInsufficientInputDiagnostic && (
              <div className="p-3 bg-amber-500/15 border-b border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                <div>
                  <strong>Edge Case Detected:</strong> Program expected more inputs than were provided in the Custom Input box.
                </div>
              </div>
            )}

            {/* Console Output Body (Adapts dynamically to Light / Dark Mode) */}
            <div 
              style={{
                backgroundColor: isDark ? '#0B0F19' : '#F8FAFC',
                color: isDark ? '#F8FAFC' : '#0F172A',
              }}
              className="flex-1 p-4 overflow-y-auto font-mono text-xs leading-relaxed transition-colors"
            >
              {executing ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 py-16 text-slate-500 dark:text-slate-400">
                  <div className="w-8 h-8 rounded-full border-2 border-cyan-500 border-t-transparent animate-spin"></div>
                  <div className="text-center space-y-1">
                    <div className="text-cyan-600 dark:text-cyan-400 font-semibold">
                      {language === 'colab' ? 'Running Colab Compute...' : 'Running in Sandbox...'}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {language === 'colab' ? 'PyTorch / Hardware stress test in progress' : `Executing ${language.toUpperCase()} binary with stdin`}
                    </div>
                  </div>
                </div>
              ) : !jobDetail ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 py-16 text-center">
                  <Terminal className="w-8 h-8 text-slate-400 dark:text-slate-600 opacity-60" />
                  <div className="font-semibold text-slate-800 dark:text-slate-200">Ready for Execution</div>
                  <div className="text-[11px] max-w-xs text-slate-600 dark:text-slate-400">
                    Select a language or Colab benchmark, and click <strong>"Run Code"</strong>.
                  </div>
                </div>
              ) : consoleTab === 'error' && stderrOutput ? (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 whitespace-pre-wrap font-mono text-xs select-all">
                  {stderrOutput}
                </div>
              ) : consoleTab === 'testcases' && testResults.length > 0 ? (
                <div className="space-y-3">
                  {jobDetail.private_cases_locked && (
                    <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-[11px] font-mono">
                      Private test cases remain hidden until the active exam ends.
                    </div>
                  )}
                  {testResults.map((tc) => (
                    <div
                      key={tc.case_no}
                      className={`p-3 rounded-xl border text-xs font-mono space-y-2 ${
                        tc.verdict === 'Accepted'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {tc.verdict === 'Accepted' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                          <span className="font-bold">Testcase #{tc.case_no}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${
                            tc.is_sample
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                              : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                          }`}>
                            {tc.is_sample ? 'Sample' : 'Private'}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px]">
                          <span>{tc.time_ms} ms</span>
                          <span className="font-bold uppercase">{tc.verdict}</span>
                        </div>
                      </div>
                      {(tc.input_data !== undefined && tc.input_data !== null) || (tc.expected_output !== undefined && tc.expected_output !== null) ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">Input</span>
                            <pre className="p-2 rounded bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 whitespace-pre-wrap text-[11px] max-h-24 overflow-y-auto">
                              {tc.input_data || '(empty)'}
                            </pre>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block mb-0.5">Expected Output</span>
                            <pre className="p-2 rounded bg-white/90 dark:bg-slate-950/80 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 whitespace-pre-wrap text-[11px] max-h-24 overflow-y-auto">
                              {tc.expected_output || '(empty)'}
                            </pre>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : stdoutOutput ? (
                <div className="space-y-2">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase tracking-wider font-bold">Standard Output (stdout):</div>
                  <pre 
                    style={{ 
                      backgroundColor: isDark ? '#020617' : '#FFFFFF', 
                      color: isDark ? '#34D399' : '#047857' 
                    }}
                    className="whitespace-pre-wrap font-mono text-xs p-3.5 rounded-xl border border-slate-200 dark:border-white/10 select-all font-semibold leading-relaxed shadow-sm"
                  >
                    {stdoutOutput}
                  </pre>
                </div>
              ) : (
                <div className="text-slate-500 dark:text-slate-400 italic">Program finished cleanly with no stdout output.</div>
              )}
            </div>

            {/* Bottom Status Bar */}
            {jobDetail && (
              <div className={`px-4 py-2.5 border-t flex items-center justify-between text-[10px] font-mono transition-colors ${
                isDark 
                  ? 'bg-slate-950 border-white/10 text-slate-400' 
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}>
                <span>Client IP: <strong className="text-cyan-600 dark:text-cyan-400">{formatClientIp(jobDetail.client_ip)}</strong></span>
                <span>Language: <strong className="uppercase text-slate-800 dark:text-slate-200">{language === 'colab' ? 'Python (Colab)' : language}</strong></span>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
