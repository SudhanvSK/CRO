import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, ProblemDetail, JobDetail } from '../../types';
import {
  Play,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Terminal,
  Cpu,
  Code2,
  FileCode2,
  Copy,
  Check,
  RotateCcw,
  BookOpen,
  Send,
  Zap
} from 'lucide-react';

const STARTER_CODE_PYTHON_CUSTOM = `# Freeform Python 3 Runner with Custom Input
import sys

def main():
    # Read custom input from stdin
    raw_input = sys.stdin.read().strip()
    if raw_input:
        print(f"Received Input: {raw_input}")
        # Example processing: split numbers and sum them
        try:
            numbers = [int(x) for x in raw_input.split()]
            print(f"Parsed Numbers: {numbers}")
            print(f"Sum of Input  : {sum(numbers)}")
        except ValueError:
            print(f"String length : {len(raw_input)} characters")
    else:
        print("Hello from CRO Sandbox! No stdin provided.")

if __name__ == '__main__':
    main()
`;

const STARTER_CODE_C_CUSTOM = `// Freeform C (GCC) Runner with Custom Input
#include <stdio.h>

int main() {
    int a, b;
    printf("==> CRO C Execution Sandbox\\n");
    // Reads two space-separated integers from custom input (stdin)
    if (scanf("%d %d", &a, &b) == 2) {
        printf("Read a = %d, b = %d\\n", a, b);
        printf("Sum    = %d\\n", a + b);
        printf("Product= %d\\n", a * b);
    } else {
        printf("Please provide two integers in the Custom Input box (e.g. 15 25).\\n");
    }
    return 0;
}
`;

const STARTER_CODE_PYTHON_PROBLEM = `# Solution for Problem Evaluation
import sys

def solve():
    parts = sys.stdin.read().split()
    if len(parts) >= 2:
        a = int(parts[0])
        b = int(parts[1])
        print(a + b)

if __name__ == '__main__':
    solve()
`;

const STARTER_CODE_C_PROBLEM = `#include <stdio.h>

int main() {
    int a, b;
    if (scanf("%d %d", &a, &b) == 2) {
        printf("%d\\n", a + b);
    }
    return 0;
}
`;

export const CodeArenaPage: React.FC = () => {
  // Mode: 'custom' (Freeform custom input runner) vs 'problem' (Lab evaluation)
  const [mode, setMode] = useState<'custom' | 'problem'>('custom');
  const [language, setLanguage] = useState<'python' | 'c'>('python');
  const [sourceCode, setSourceCode] = useState<string>(STARTER_CODE_PYTHON_CUSTOM);
  const [customInput, setCustomInput] = useState<string>('15 25');

  // Problems
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(null);
  const [selectedProblem, setSelectedProblem] = useState<ProblemDetail | null>(null);

  // Execution state
  const [executing, setExecuting] = useState(false);
  const [jobDetail, setJobDetail] = useState<JobDetail | null>(null);
  const [consoleTab, setConsoleTab] = useState<'output' | 'error' | 'testcases'>('output');
  const [copiedOutput, setCopiedOutput] = useState(false);

  useEffect(() => {
    api.listProblems().then((list) => {
      setProblems(list);
      if (list.length > 0) {
        setSelectedProblemId(list[0].problem_id);
      }
    }).catch(console.error);
  }, []);

  useEffect(() => {
    if (selectedProblemId) {
      api.getProblem(selectedProblemId).then(setSelectedProblem).catch(console.error);
    }
  }, [selectedProblemId]);

  // Handle Mode & Language switch
  const handleModeSwitch = (newMode: 'custom' | 'problem') => {
    setMode(newMode);
    if (newMode === 'custom') {
      setSourceCode(language === 'python' ? STARTER_CODE_PYTHON_CUSTOM : STARTER_CODE_C_CUSTOM);
    } else {
      setSourceCode(language === 'python' ? STARTER_CODE_PYTHON_PROBLEM : STARTER_CODE_C_PROBLEM);
    }
  };

  const handleLanguageSwitch = (newLang: 'python' | 'c') => {
    setLanguage(newLang);
    if (mode === 'custom') {
      setSourceCode(newLang === 'python' ? STARTER_CODE_PYTHON_CUSTOM : STARTER_CODE_C_CUSTOM);
    } else {
      setSourceCode(newLang === 'python' ? STARTER_CODE_PYTHON_PROBLEM : STARTER_CODE_C_PROBLEM);
    }
  };

  const handleResetCode = () => {
    if (confirm('Reset code to default template?')) {
      if (mode === 'custom') {
        setSourceCode(language === 'python' ? STARTER_CODE_PYTHON_CUSTOM : STARTER_CODE_C_CUSTOM);
      } else {
        setSourceCode(language === 'python' ? STARTER_CODE_PYTHON_PROBLEM : STARTER_CODE_C_PROBLEM);
      }
    }
  };

  // Poll active execution until terminal state
  const pollJobExecution = async (jobId: number) => {
    const maxTries = 40;
    let tries = 0;

    const interval = setInterval(async () => {
      tries++;
      try {
        const detail = await api.getJobDetail(jobId);
        setJobDetail(detail);

        if (['completed', 'failed', 'released', 'cancelled'].includes(detail.state)) {
          clearInterval(interval);
          setExecuting(false);
          // Auto switch to error tab if there's an error and no stdout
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

  // Execute Code (Run Code or Submit Solution)
  const handleExecute = async (isSubmission: boolean) => {
    setExecuting(true);
    setJobDetail(null);

    try {
      const payload: any = {
        workload_type: 'code_eval',
        cpu_milli: 1000,
        ram_mib: 512,
        vram_mib: 0,
        time_limit_s: 10,
        source_code: sourceCode,
      };

      if (isSubmission && mode === 'problem' && selectedProblemId) {
        // Evaluate against problem test cases
        payload.problem_id = selectedProblemId;
      } else {
        // Freeform / Custom Input execution without test cases
        payload.problem_id = null;
        payload.custom_input = customInput;
      }

      const res = await api.submitJob(payload);
      pollJobExecution(res.job_id);
    } catch (err: any) {
      alert(`Submission failed: ${err.message || err}`);
      setExecuting(false);
    }
  };

  const latestAttempt = jobDetail?.attempts?.[jobDetail.attempts.length - 1];
  const stdoutOutput = latestAttempt?.stdout || '';
  const stderrOutput = latestAttempt?.stderr || '';
  const testResults = latestAttempt?.test_results || [];

  const handleCopyOutput = () => {
    navigator.clipboard.writeText(stdoutOutput);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/10 dark:border-white/10 border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-100 dark:text-slate-100 text-slate-900 flex items-center gap-2">
            <Code2 className="w-6 h-6 text-cyan-400" />
            <span>Interactive Code Arena</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-normal">
              LeetCode-Style Sandbox
            </span>
          </h1>
          <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 mt-0.5">
            Compile, supply custom inputs, run standalone programs, or submit solutions against official problem test cases
          </p>
        </div>

        {/* Mode Toggle Pills */}
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-900/60 dark:bg-slate-900/60 bg-slate-200/80 border border-white/10 dark:border-white/10 border-slate-300">
          <button
            type="button"
            onClick={() => handleModeSwitch('custom')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              mode === 'custom'
                ? 'bg-gradient-to-r from-cyan-500 to-sky-600 text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200 dark:hover:text-slate-200 hover:text-slate-900'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Custom Input Playground</span>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('problem')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              mode === 'problem'
                ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md'
                : 'text-slate-400 hover:text-slate-200 dark:hover:text-slate-200 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Problem Evaluation</span>
          </button>
        </div>
      </div>

      {/* Problem Description Card (Only in Problem Mode) */}
      {mode === 'problem' && (
        <div className="glass-card p-4 space-y-3 border border-sky-500/20 bg-sky-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-300 dark:text-slate-300 text-slate-700">Select Problem:</label>
              <select
                value={selectedProblemId || ''}
                onChange={(e) => setSelectedProblemId(Number(e.target.value))}
                className="glass-input text-xs font-medium py-1 px-2.5"
              >
                {problems.map((p) => (
                  <option key={p.problem_id} value={p.problem_id} className="bg-slate-900 text-white">
                    #{p.problem_id} - {p.title}
                  </option>
                ))}
              </select>
            </div>

            {selectedProblem && (
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-sky-500/20 text-sky-400 border border-sky-500/30">
                  {selectedProblem.time_limit_ms} ms Limit
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-purple-500/20 text-purple-400 border border-purple-500/30">
                  {selectedProblem.memory_limit_mib} MB RAM
                </span>
              </div>
            )}
          </div>

          {selectedProblem && (
            <div className="text-xs space-y-2">
              <p className="text-slate-200 dark:text-slate-200 text-slate-800 leading-relaxed font-sans">
                {selectedProblem.description}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Main Workspace (Editor + Custom Input + Output Console) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Left Column: Code Editor & Custom Input Box (7 Cols) */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* Editor Header Bar */}
          <div className="glass-card p-3 flex items-center justify-between gap-3 border border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-cyan-400" />
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/40 border border-white/10 text-xs font-mono">
                <button
                  type="button"
                  onClick={() => handleLanguageSwitch('python')}
                  className={`px-2.5 py-1 rounded-md transition-all ${
                    language === 'python'
                      ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Python 3
                </button>
                <button
                  type="button"
                  onClick={() => handleLanguageSwitch('c')}
                  className={`px-2.5 py-1 rounded-md transition-all ${
                    language === 'c'
                      ? 'bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  C (GCC)
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetCode}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="Reset starter template"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Code Textarea */}
          <div className="rounded-xl overflow-hidden border border-white/15 dark:border-white/15 border-slate-300 shadow-xl bg-[#0B0F19]">
            <div className="px-4 py-2 bg-slate-950/80 border-b border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse"></span>
                <span>{language === 'python' ? 'solution.py' : 'solution.c'}</span>
              </span>
              <span>UTF-8</span>
            </div>
            <textarea
              rows={13}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              className="w-full p-4 font-mono text-xs leading-relaxed bg-[#0B0F19] text-slate-100 outline-none resize-y selection:bg-cyan-500/30"
              spellCheck={false}
              placeholder={language === 'python' ? '# Write your Python code here...' : '// Write your C code here...'}
            />
          </div>

          {/* LeetCode Custom Testcase Input (stdin) Box */}
          <div className="glass-card p-4 space-y-2 border border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5 font-mono">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span>Custom Input (stdin)</span>
              </label>
              <span className="text-[10px] font-mono text-slate-400">
                Fed to <code>scanf()</code> or <code>sys.stdin</code>
              </span>
            </div>
            <textarea
              rows={3}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              className="glass-input w-full font-mono text-xs text-amber-300 dark:text-amber-300 text-amber-900 bg-black/40"
              placeholder="Enter custom input values (e.g. 15 25)..."
            />
          </div>

          {/* Action Execution Bar */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span>Limits: 1.0 Core • 512 MB RAM</span>
            </div>

            <div className="flex items-center gap-2">
              {/* Run Code Button (Freeform execution with custom input) */}
              <button
                type="button"
                onClick={() => handleExecute(false)}
                disabled={executing}
                className="tactile-btn tactile-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <Play className={`w-3.5 h-3.5 text-emerald-400 ${executing ? 'animate-spin' : ''}`} />
                <span>{executing ? 'Executing...' : 'Run Code'}</span>
              </button>

              {/* Submit Solution Button (Evaluates against test cases in problem mode) */}
              {mode === 'problem' && (
                <button
                  type="button"
                  onClick={() => handleExecute(true)}
                  disabled={executing}
                  className="tactile-btn tactile-btn-primary px-5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-md"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Submit Solution</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: LeetCode Console / Output Pane (5 Cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card flex flex-col h-full min-h-[500px] border border-white/10 dark:border-white/10 border-slate-200 overflow-hidden shadow-2xl">
            
            {/* Console Header Bar with Tabs */}
            <div className="p-3 bg-slate-950/70 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConsoleTab('output')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    consoleTab === 'output'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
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
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'text-rose-400 hover:text-white'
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
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                      consoleTab === 'testcases'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'text-sky-400 hover:text-white'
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
                  className="p-1 rounded text-slate-400 hover:text-white transition-colors"
                  title="Copy console output"
                >
                  {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            {/* Execution Verdict & Runtime Banner */}
            {jobDetail && latestAttempt && (
              <div className={`p-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono ${
                latestAttempt.verdict === 'Accepted'
                  ? 'bg-emerald-500/10 text-emerald-300 border-b-emerald-500/20'
                  : latestAttempt.verdict === 'Wrong Answer'
                  ? 'bg-amber-500/10 text-amber-300 border-b-amber-500/20'
                  : 'bg-rose-500/10 text-rose-300 border-b-rose-500/20'
              }`}>
                <div className="flex items-center gap-2">
                  {latestAttempt.verdict === 'Accepted' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400" />
                  )}
                  <span className="font-bold text-sm tracking-wide">
                    {latestAttempt.verdict || 'Completed'}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-[11px] opacity-80">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>Job #{jobDetail.job_id}</span>
                  </span>
                  <span>Exit: {latestAttempt.end_reason || 'ok'}</span>
                </div>
              </div>
            )}

            {/* Console Output Body */}
            <div className="flex-1 p-4 bg-[#0B0F19] overflow-y-auto font-mono text-xs leading-relaxed text-slate-200">
              {executing ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 py-16 text-slate-400">
                  <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin"></div>
                  <div className="text-center space-y-1">
                    <div className="text-cyan-400 font-semibold">Running Code in Isolated Sandbox...</div>
                    <div className="text-[10px] text-slate-500">Allocating CPU container & streaming standard I/O</div>
                  </div>
                </div>
              ) : !jobDetail ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 py-16 text-slate-500 text-center">
                  <Terminal className="w-8 h-8 opacity-40" />
                  <div className="font-medium text-slate-400">Ready for Execution</div>
                  <div className="text-[11px] max-w-xs text-slate-500">
                    Write your code, supply custom stdin, and click <strong>"Run Code"</strong> to see immediate output here.
                  </div>
                </div>
              ) : consoleTab === 'error' && stderrOutput ? (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 whitespace-pre-wrap font-mono text-xs">
                  {stderrOutput}
                </div>
              ) : consoleTab === 'testcases' && testResults.length > 0 ? (
                <div className="space-y-3">
                  {testResults.map((tc) => (
                    <div
                      key={tc.case_no}
                      className={`p-3 rounded-xl border flex items-center justify-between text-xs font-mono ${
                        tc.verdict === 'Accepted'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {tc.verdict === 'Accepted' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400" />
                        )}
                        <span className="font-bold">Testcase #{tc.case_no}</span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span>{tc.time_ms} ms</span>
                        <span className="font-bold uppercase">{tc.verdict}</span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : stdoutOutput ? (
                <div className="space-y-2">
                  <div className="text-[10px] text-slate-500 uppercase tracking-wider font-bold">Standard Output:</div>
                  <pre className="whitespace-pre-wrap font-mono text-xs text-slate-100 bg-black/40 p-3 rounded-lg border border-white/5 select-all">
                    {stdoutOutput}
                  </pre>
                </div>
              ) : (
                <div className="text-slate-400 italic">Program finished cleanly with no stdout output.</div>
              )}
            </div>

            {/* Bottom Status Footer */}
            {jobDetail && (
              <div className="px-4 py-2.5 bg-slate-950 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>Client IP: <strong className="text-cyan-400">{jobDetail.client_ip || '127.0.0.1'}</strong></span>
                <span>Attempts: {jobDetail.attempts?.length || 1}</span>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
