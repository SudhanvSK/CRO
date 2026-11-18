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
  Copy,
  Check,
  RotateCcw,
  BookOpen,
  Send,
  Zap,
  Sun,
  Moon,
  HelpCircle
} from 'lucide-react';

// =====================================================================
// ROBUST STARTER TEMPLATES WITH EDGE-CASE INPUT HANDLING (0, 1, 2 Inputs)
// =====================================================================

const TEMPLATE_PYTHON = `# Python 3 - LeetCode Style Runner
# Handles edge cases: 0 inputs, 1 input, or 2+ inputs gracefully
import sys

def main():
    # Read all tokens from standard input (stdin)
    raw = sys.stdin.read().split()
    print(f"==> Tokens Received ({len(raw)}): {raw}")

    # Edge Case Check: If user provided 0 inputs
    if len(raw) == 0:
        print("[Notice] No input provided in Custom Input box.")
        print("Please enter two numbers (e.g. '15 25') in the Custom Input box.")
        return

    # Edge Case Check: If user provided only 1 input
    if len(raw) == 1:
        val1 = int(raw[0])
        print(f"[Warning] Only 1 input provided (a = {val1}). Expected 2 inputs.")
        print(f"Result with single input: Square = {val1 ** 2}")
        return

    # Standard Case: 2 or more inputs provided
    a = int(raw[0])
    b = int(raw[1])
    print(f"Input a = {a}, b = {b}")
    print(f"Sum     = {a + b}")
    print(f"Product = {a * b}")

if __name__ == '__main__':
    main()
`;

const TEMPLATE_C = `// C (GCC 15.1) - LeetCode Style Runner
// Handles edge cases: 0 inputs, 1 input, or 2+ inputs gracefully
#include <stdio.h>
#include <stdlib.h>

int main() {
    int a, b;
    printf("==> CRO C Execution Sandbox\\n");

    // scanf returns the number of successfully read items (0, 1, or 2)
    int count = scanf("%d %d", &a, &b);

    if (count == 2) {
        printf("Success: Read 2 inputs (a = %d, b = %d)\\n", a, b);
        printf("Sum     = %d\\n", a + b);
        printf("Product = %d\\n", a * b);
    } else if (count == 1) {
        printf("[Warning] Insufficient input: Only 1 input was provided (a = %d).\\n", a);
        printf("Expected 2 inputs. Please add a second number in Custom Input.\\n");
    } else {
        printf("[Notice] No integer input provided in the Custom Input box.\\n");
        printf("Type two space-separated numbers (e.g. 15 25) to test.\\n");
    }

    return 0;
}
`;

const TEMPLATE_CPP = `// C++ (G++ 15.1 - std=c++17) - LeetCode Style Runner
// Handles edge cases: 0 inputs, 1 input, or 2+ inputs gracefully
#include <iostream>
#include <vector>
#include <string>

int main() {
    std::ios_base::sync_with_stdio(false);
    std::cin.tie(NULL);

    std::cout << "==> CRO C++ Sandbox Runner (std=c++17)\\n";

    int a, b;
    if (std::cin >> a >> b) {
        std::cout << "Read a = " << a << ", b = " << b << "\\n";
        std::cout << "Sum    = " << (a + b) << "\\n";
        std::cout << "Diff   = " << (a - b) << "\\n";
    } else if (std::cin.clear(), std::cin >> a) {
        std::cout << "[Warning] Only 1 input received (a = " << a << "). Expected 2 inputs.\\n";
        std::cout << "Defaulting second input b = 0. Sum = " << a << "\\n";
    } else {
        std::cout << "[Notice] No inputs detected in Custom Input (stdin).\\n";
        std::cout << "Please provide input values (e.g. '35 65') in the box below.\\n";
    }

    return 0;
}
`;

const TEMPLATE_JAVA = `// Java (OpenJDK 25) - LeetCode Style Runner
// Handles edge cases: 0 inputs, 1 input, or 2+ inputs gracefully
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        System.out.println("==> CRO Java Sandbox Runner (OpenJDK 25)");
        Scanner sc = new Scanner(System.in);

        if (!sc.hasNextInt()) {
            System.out.println("[Notice] No integer inputs provided in Custom Input box.");
            System.out.println("Type two numbers (e.g. '50 50') in the Custom Input box to test.");
            return;
        }

        int a = sc.nextInt();

        if (!sc.hasNextInt()) {
            System.out.println("[Warning] Insufficient input: Only 1 input provided (a = " + a + ").");
            System.out.println("Expected 2 inputs. Single-value result: " + (a * 10));
            return;
        }

        int b = sc.nextInt();
        System.out.println("Read a = " + a + ", b = " + b);
        System.out.println("Sum    = " + (a + b));
        System.out.println("Mult   = " + (a * b));
    }
}
`;

export const CodeArenaPage: React.FC = () => {
  // Mode: 'custom' (Freeform custom input runner) vs 'problem' (Lab evaluation)
  const [mode, setMode] = useState<'custom' | 'problem'>('custom');
  const [language, setLanguage] = useState<'python' | 'c' | 'cpp' | 'java'>('python');
  const [editorTheme, setEditorTheme] = useState<'dark' | 'light'>('dark');
  const [sourceCode, setSourceCode] = useState<string>(TEMPLATE_PYTHON);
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

  const getTemplateFor = (lang: 'python' | 'c' | 'cpp' | 'java') => {
    switch (lang) {
      case 'c': return TEMPLATE_C;
      case 'cpp': return TEMPLATE_CPP;
      case 'java': return TEMPLATE_JAVA;
      default: return TEMPLATE_PYTHON;
    }
  };

  const handleLanguageSwitch = (newLang: 'python' | 'c' | 'cpp' | 'java') => {
    setLanguage(newLang);
    setSourceCode(getTemplateFor(newLang));
  };

  const handleResetCode = () => {
    if (confirm(`Reset ${language.toUpperCase()} code to default template?`)) {
      setSourceCode(getTemplateFor(language));
    }
  };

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
    setExecuting(true);
    setJobDetail(null);

    try {
      const payload: any = {
        workload_type: 'code_eval',
        cpu_milli: 1000,
        ram_mib: 512,
        vram_mib: 0,
        time_limit_s: 10,
        language: language,
        source_code: sourceCode,
      };

      if (isSubmission && mode === 'problem' && selectedProblemId) {
        payload.problem_id = selectedProblemId;
      } else {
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

  // Check for insufficient input flag
  const hasInsufficientInputDiagnostic = stderrOutput.includes('Insufficient Input Detected');

  const handleCopyOutput = () => {
    navigator.clipboard.writeText(stdoutOutput);
    setCopiedOutput(true);
    setTimeout(() => setCopiedOutput(false), 2000);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      
      {/* Top Header Bar */}
      <div className="glass-card p-4 sm:p-5 border border-white/10 dark:border-white/10 border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-cyan-500 via-sky-600 to-indigo-600 flex items-center justify-center shadow-md shadow-cyan-500/20 text-white">
            <Code2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                Interactive Code Arena
              </h1>
              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 dark:text-cyan-600 border border-cyan-500/20">
                LeetCode Engine
              </span>
            </div>
            <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
              Multi-Language Sandbox • Python 3, C (GCC 15), C++ (G++ 15), Java 25 (LTS)
            </p>
          </div>
        </div>

        {/* Mode Toggle Controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/60 dark:bg-slate-900/60 bg-slate-100 border border-white/10 dark:border-white/10 border-slate-300">
            <button
              type="button"
              onClick={() => { setMode('custom'); setSourceCode(getTemplateFor(language)); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                mode === 'custom'
                  ? 'bg-gradient-to-r from-cyan-500 to-sky-600 text-white shadow-md'
                  : 'text-slate-400 dark:text-slate-400 text-slate-600 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Custom Input</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('problem')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                mode === 'problem'
                  ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-md'
                  : 'text-slate-400 dark:text-slate-400 text-slate-600 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Lab Problem</span>
            </button>
          </div>
        </div>
      </div>

      {/* Problem Selection & Details Banner (Only in Problem Mode) */}
      {mode === 'problem' && (
        <div className="glass-card p-4 space-y-3 border border-sky-500/20 bg-sky-500/5 transition-all">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-300 dark:text-slate-300 text-slate-700">Lab Problem:</label>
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
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-sky-500/20 text-sky-400 dark:text-sky-700 border border-sky-500/30">
                  {selectedProblem.time_limit_ms} ms Limit
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-purple-500/20 text-purple-400 dark:text-purple-700 border border-purple-500/30">
                  {selectedProblem.memory_limit_mib} MB RAM
                </span>
              </div>
            )}
          </div>

          {selectedProblem && (
            <p className="text-xs text-slate-200 dark:text-slate-200 text-slate-800 leading-relaxed font-sans">
              {selectedProblem.description}
            </p>
          )}
        </div>
      )}

      {/* Workspace Grid (Editor on Left, Console on Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Left Column: Editor & Inputs (7 Columns) */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* Language Selector Bar & Theme Switch */}
          <div className="glass-card p-3 flex flex-wrap items-center justify-between gap-3 border border-white/10 dark:border-white/10 border-slate-200">
            {/* 4 Language Buttons */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'python', label: 'Python 3', icon: 'py' },
                { id: 'c', label: 'C (GCC)', icon: 'c' },
                { id: 'cpp', label: 'C++ (G++)', icon: 'cpp' },
                { id: 'java', label: 'Java 25', icon: 'java' },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => handleLanguageSwitch(l.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all flex items-center gap-1.5 ${
                    language === l.id
                      ? 'bg-cyan-500/20 text-cyan-300 dark:text-cyan-800 border border-cyan-500/40 font-bold shadow-sm'
                      : 'bg-white/5 dark:bg-white/5 bg-slate-100 text-slate-400 dark:text-slate-400 text-slate-600 hover:text-slate-900 dark:hover:text-white border border-transparent'
                  }`}
                >
                  <span className="text-[10px] uppercase opacity-75 font-bold">[{l.icon}]</span>
                  <span>{l.label}</span>
                </button>
              ))}
            </div>

            {/* Editor Theme & Reset Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorTheme(editorTheme === 'dark' ? 'light' : 'dark')}
                className="p-1.5 rounded-lg border border-white/10 dark:border-white/10 border-slate-300 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/10 transition-colors"
                title={`Toggle editor canvas theme (Current: ${editorTheme})`}
              >
                {editorTheme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              </button>

              <button
                type="button"
                onClick={handleResetCode}
                className="p-1.5 rounded-lg border border-white/10 dark:border-white/10 border-slate-300 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/10 transition-colors"
                title="Reset to safe starter template"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* High-Contrast Code Editor Canvas */}
          <div className={`rounded-xl overflow-hidden border shadow-lg transition-all ${
            editorTheme === 'dark'
              ? 'border-slate-800 bg-[#0B0F19]'
              : 'border-slate-300 bg-white'
          }`}>
            <div className={`px-4 py-2 border-b flex items-center justify-between text-[11px] font-mono ${
              editorTheme === 'dark'
                ? 'bg-slate-950/80 border-slate-800 text-slate-400'
                : 'bg-slate-100 border-slate-200 text-slate-700 font-semibold'
            }`}>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse"></span>
                <span>
                  {language === 'python' ? 'Solution.py' : language === 'c' ? 'solution.c' : language === 'cpp' ? 'solution.cpp' : 'Main.java'}
                </span>
              </div>
              <span className="text-[10px] opacity-75">UTF-8 • Sandbox Isolated</span>
            </div>

            <textarea
              rows={14}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              style={{
                backgroundColor: editorTheme === 'dark' ? '#0B0F19' : '#FFFFFF',
                color: editorTheme === 'dark' ? '#F8FAFC' : '#0F172A',
              }}
              className="w-full p-4 font-mono text-xs leading-relaxed outline-none resize-y selection:bg-cyan-500/30"
              spellCheck={false}
              placeholder={`// Write your ${language.toUpperCase()} code here...`}
            />
          </div>

          {/* LeetCode Custom Testcase Input (stdin) Box */}
          <div className="glass-card p-4 space-y-2 border border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5 font-mono">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span>Custom Input (stdin)</span>
              </label>
              <span className="text-[10px] font-mono text-slate-400 dark:text-slate-400 text-slate-600">
                Streamed directly to <code>scanf()</code>, <code>std::cin</code>, or <code>Scanner</code>
              </span>
            </div>

            <textarea
              rows={3}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              className="glass-input w-full font-mono text-xs text-amber-400 dark:text-amber-800 font-semibold"
              placeholder="Enter space-separated inputs (e.g. '15 25' or '42'). You can test 0 inputs, 1 input, or 2+ inputs to observe edge-case handling."
            />

            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-400 text-slate-600">
              <HelpCircle className="w-3 h-3 text-cyan-400 flex-shrink-0" />
              <span>
                <strong>Edge Case Tip:</strong> If your code expects 2 inputs, try providing only 1 or leaving it empty to verify graceful handling!
              </span>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="text-[11px] font-mono text-slate-400 dark:text-slate-400 text-slate-600 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span>Resource Sandbox: 1.0 Core • 512 MB RAM</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExecute(false)}
                disabled={executing}
                className="tactile-btn tactile-btn-secondary px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all hover:-translate-y-0.5"
              >
                <Play className={`w-3.5 h-3.5 text-emerald-400 ${executing ? 'animate-spin' : ''}`} />
                <span>{executing ? 'Running Sandbox...' : 'Run Code'}</span>
              </button>

              {mode === 'problem' && (
                <button
                  type="button"
                  onClick={() => handleExecute(true)}
                  disabled={executing}
                  className="tactile-btn tactile-btn-primary px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 shadow-lg shadow-sky-500/20 transition-all hover:-translate-y-0.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Submit Solution</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Console / Execution Output (5 Columns) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card flex flex-col h-full min-h-[540px] border border-white/10 dark:border-white/10 border-slate-200 overflow-hidden shadow-2xl">
            
            {/* Console Header Tabs */}
            <div className="p-3 bg-slate-950/80 dark:bg-slate-950/80 bg-slate-100 border-b border-white/10 dark:border-white/10 border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setConsoleTab('output')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                    consoleTab === 'output'
                      ? 'bg-cyan-500/20 text-cyan-300 dark:text-cyan-800 border border-cyan-500/40 font-bold'
                      : 'text-slate-400 dark:text-slate-400 text-slate-600 hover:text-slate-900 dark:hover:text-white'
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
                        ? 'bg-rose-500/20 text-rose-300 dark:text-rose-800 border border-rose-500/40 font-bold'
                        : 'text-rose-400 hover:text-rose-300'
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
                        ? 'bg-sky-500/20 text-sky-300 dark:text-sky-800 border border-sky-500/40 font-bold'
                        : 'text-sky-400 hover:text-sky-300'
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
                  className="p-1 rounded text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                  title="Copy output"
                >
                  {copiedOutput ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>

            {/* Verdict & Metrics Bar */}
            {jobDetail && latestAttempt && (
              <div className={`p-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-mono ${
                latestAttempt.verdict === 'Accepted'
                  ? 'bg-emerald-500/10 text-emerald-400 dark:text-emerald-800 border-b-emerald-500/20'
                  : latestAttempt.verdict === 'Wrong Answer'
                  ? 'bg-amber-500/10 text-amber-400 dark:text-amber-800 border-b-amber-500/20'
                  : 'bg-rose-500/10 text-rose-400 dark:text-rose-800 border-b-rose-500/20'
              }`}>
                <div className="flex items-center gap-2">
                  {latestAttempt.verdict === 'Accepted' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400" />
                  )}
                  <span className="font-bold text-sm">
                    {latestAttempt.verdict || 'Completed'}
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
            )}

            {/* Edge Case Warning Banner */}
            {hasInsufficientInputDiagnostic && (
              <div className="p-3 bg-amber-500/15 border-b border-amber-500/30 text-amber-300 dark:text-amber-900 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div>
                  <strong>Edge Case Detected:</strong> Your program expected more inputs than were provided in the Custom Input box!
                </div>
              </div>
            )}

            {/* Console Output Body */}
            <div 
              style={{
                backgroundColor: '#0B0F19',
                color: '#F8FAFC',
              }}
              className="flex-1 p-4 overflow-y-auto font-mono text-xs leading-relaxed"
            >
              {executing ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 py-16 text-slate-400">
                  <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin"></div>
                  <div className="text-center space-y-1">
                    <div className="text-cyan-400 font-semibold">Running in Sandbox...</div>
                    <div className="text-[10px] text-slate-500">Executing {language.toUpperCase()} binary and piping stdin</div>
                  </div>
                </div>
              ) : !jobDetail ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 py-16 text-slate-500 text-center">
                  <Terminal className="w-8 h-8 opacity-40 text-slate-400" />
                  <div className="font-medium text-slate-400">Ready for Execution</div>
                  <div className="text-[11px] max-w-xs text-slate-500">
                    Write code in Python, C, C++, or Java, type custom input values, and click <strong>"Run Code"</strong>.
                  </div>
                </div>
              ) : consoleTab === 'error' && stderrOutput ? (
                <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-200 whitespace-pre-wrap font-mono text-xs select-all">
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
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider font-bold">Standard Output (stdout):</div>
                  <pre 
                    style={{ backgroundColor: '#020617', color: '#F8FAFC' }}
                    className="whitespace-pre-wrap font-mono text-xs p-3 rounded-lg border border-white/10 select-all"
                  >
                    {stdoutOutput}
                  </pre>
                </div>
              ) : (
                <div className="text-slate-400 italic">Program finished cleanly with no stdout output.</div>
              )}
            </div>

            {/* Bottom Status Bar */}
            {jobDetail && (
              <div className="px-4 py-2.5 bg-slate-950 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>Client IP: <strong className="text-cyan-400">{jobDetail.client_ip || '127.0.0.1'}</strong></span>
                <span>Language: <strong className="uppercase text-slate-300">{language}</strong></span>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
