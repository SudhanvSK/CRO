import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { 
  X, Send, Cpu, Server, Clock, Code, AlertTriangle, BookOpen
} from 'lucide-react';

interface SubmitWorkloadModalProps {
  onClose: () => void;
  onSuccess: (jobId: number) => void;
}

const DEFAULT_CODE_EVAL_PYTHON = `import sys

def main():
    tokens = sys.stdin.read().split()
    if len(tokens) >= 2:
        a = int(tokens[0])
        b = int(tokens[1])
        print(a + b)

if __name__ == '__main__':
    main()
`;

const DEFAULT_CODE_EVAL_C = `#include <stdio.h>

int main() {
    int a, b;
    if (scanf("%d %d", &a, &b) == 2) {
        printf("%d\\n", a + b);
    }
    return 0;
}
`;

const DEFAULT_CODE_EVAL_CPP = `#include <iostream>

int main() {
    std::ios_base::sync_with_stdio(false);
    std::cin.tie(NULL);
    int a, b;
    if (std::cin >> a >> b) {
        std::cout << (a + b) << "\\n";
    }
    return 0;
}
`;

const DEFAULT_CODE_EVAL_JAVA = `import java.util.Scanner;

public class Solution {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        if (sc.hasNextInt()) {
            int a = sc.nextInt();
            if (sc.hasNextInt()) {
                int b = sc.nextInt();
                System.out.println(a + b);
            }
        }
    }
}
`;

export const SubmitWorkloadModal: React.FC<SubmitWorkloadModalProps> = ({ onClose, onSuccess }) => {
  // Evaluation Workload parameters
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(1);
  const [selectedLabSessionId, setSelectedLabSessionId] = useState<number | null>(null);
  const [language, setLanguage] = useState<'python' | 'c' | 'cpp' | 'java'>('c');
  const [sourceCode, setSourceCode] = useState(DEFAULT_CODE_EVAL_C);

  // Resource parameters
  const [cpuMilli, setCpuMilli] = useState(1000); // 1 vCPU
  const [ramMib, setRamMib] = useState(512);     // 512 MB RAM
  const [timeLimitS, setTimeLimitS] = useState(5); // 5s timeout

  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listProblems().then((plist) => {
      setProblems(plist);
      if (plist.length > 0 && !selectedProblemId) {
        setSelectedProblemId(plist[0].problem_id);
      }
    }).catch(console.error);

    api.listLabSessions().then((sessions) => {
      const active = sessions.filter((s) => s.is_active);
      setLabSessions(active);
      setSelectedLabSessionId((prev) => {
        if (prev && active.some((s) => s.lab_session_id === prev)) return prev;
        return active.length > 0 ? active[0].lab_session_id : null;
      });
    }).catch(console.error);
  }, []);

  const handleLanguageChange = (lang: 'python' | 'c' | 'cpp' | 'java') => {
    setLanguage(lang);
    if (lang === 'python') setSourceCode(DEFAULT_CODE_EVAL_PYTHON);
    else if (lang === 'c') setSourceCode(DEFAULT_CODE_EVAL_C);
    else if (lang === 'cpp') setSourceCode(DEFAULT_CODE_EVAL_CPP);
    else if (lang === 'java') setSourceCode(DEFAULT_CODE_EVAL_JAVA);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProblemId) {
      setError('Please select an evaluation problem.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload: any = {
        workload_type: 'code_eval',
        problem_id: selectedProblemId,
        lab_session_id: selectedLabSessionId,
        language: language,
        source_code: sourceCode,
        cpu_milli: cpuMilli,
        ram_mib: ramMib,
        vram_mib: 0,
        time_limit_s: timeLimitS,
      };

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
      <div className="glass-card max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-white/15 dark:border-white/15 border-slate-300 shadow-2xl">
        
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/10 dark:border-white/10 border-slate-200 flex items-center justify-between bg-slate-900/70 dark:bg-slate-900/70 bg-slate-100">
          <div>
            <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-base sm:text-lg flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-sky-400" />
              <span>Submit Solution for Evaluation</span>
            </h2>
            <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
              Submit your code for automated compilation and test case verification
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="p-1.5 rounded-lg text-slate-400 hover:text-white dark:hover:text-white hover:text-slate-900 hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 dark:text-rose-300 text-rose-700 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Problem & Session Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5">
                Evaluation Problem
              </label>
              <select
                value={selectedProblemId || ''}
                onChange={(e) => setSelectedProblemId(Number(e.target.value))}
                className="glass-input w-full text-xs font-medium"
              >
                {problems.map((p) => (
                  <option key={p.problem_id} value={p.problem_id} className="bg-slate-900 text-white">
                    #{p.problem_id} - {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5">
                Active Lab / Evaluation Session
              </label>
              <select
                value={selectedLabSessionId || ''}
                onChange={(e) => setSelectedLabSessionId(e.target.value ? Number(e.target.value) : null)}
                className="glass-input w-full text-xs font-medium"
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

          {/* Language Selector */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 dark:text-slate-300 text-slate-700 mb-1.5">
              Programming Language
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'c', label: 'C (GCC 15)' },
                { id: 'cpp', label: 'C++ (G++ 15)' },
                { id: 'java', label: 'Java 25 (LTS)' },
                { id: 'python', label: 'Python 3' },
              ].map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => handleLanguageChange(l.id as any)}
                  className={`py-2 px-2 text-xs font-mono font-semibold rounded-xl border text-center transition-all ${
                    language === l.id
                      ? 'bg-sky-500/20 text-sky-300 dark:text-sky-800 border-sky-500/50 shadow-sm'
                      : 'bg-slate-900/40 dark:bg-slate-900/40 bg-white text-slate-400 dark:text-slate-400 text-slate-600 border-white/10 dark:border-white/10 border-slate-200 hover:bg-white/10'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          {/* Resource Allocations */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* CPU Selection */}
            <div className="p-3 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" /> CPU Cores
                </span>
                <span className="font-mono text-cyan-400 font-bold">{cpuMilli / 1000} vCPU</span>
              </div>
              <div className="flex items-center gap-1">
                {[
                  { m: 1000, label: '1' },
                  { m: 2000, label: '2' },
                  { m: 4000, label: '4' },
                ].map((p) => (
                  <button
                    key={p.m}
                    type="button"
                    onClick={() => setCpuMilli(p.m)}
                    className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                      cpuMilli === p.m
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                        : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* RAM Selection */}
            <div className="p-3 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-purple-400" /> Memory
                </span>
                <span className="font-mono text-purple-400 font-bold">{ramMib} MB</span>
              </div>
              <div className="flex items-center gap-1">
                {[
                  { m: 256, label: '256M' },
                  { m: 512, label: '512M' },
                  { m: 1024, label: '1GB' },
                ].map((p) => (
                  <button
                    key={p.m}
                    type="button"
                    onClick={() => setRamMib(p.m)}
                    className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                      ramMib === p.m
                        ? 'bg-purple-500/20 text-purple-300 border-purple-500/40 font-bold'
                        : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Timeout Selection */}
            <div className="p-3 rounded-xl bg-slate-900/50 dark:bg-slate-900/50 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-400" /> Timeout
                </span>
                <span className="font-mono text-emerald-400 font-bold">{timeLimitS}s</span>
              </div>
              <div className="flex items-center gap-1">
                {[
                  { s: 2, label: '2s' },
                  { s: 5, label: '5s' },
                  { s: 10, label: '10s' },
                ].map((p) => (
                  <button
                    key={p.s}
                    type="button"
                    onClick={() => setTimeLimitS(p.s)}
                    className={`flex-1 py-1 rounded text-[11px] font-mono border transition-all ${
                      timeLimitS === p.s
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold'
                        : 'bg-white/5 text-slate-400 border-white/5 hover:bg-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Solution Code Editor */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 flex items-center gap-1.5">
              <Code className="w-3.5 h-3.5 text-sky-400" />
              <span>Solution Source Code</span>
            </label>
            <textarea
              rows={9}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              className="glass-input w-full font-mono text-xs leading-relaxed text-slate-200"
              placeholder={`// Write your ${language.toUpperCase()} solution code here...`}
              spellCheck={false}
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10 dark:border-white/10 border-slate-200">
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
              className="tactile-btn tactile-btn-primary px-5 py-2 text-xs rounded-xl flex items-center gap-2 shadow-lg shadow-sky-500/20"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Submitting...' : 'Submit for Evaluation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
