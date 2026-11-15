import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { FileCode, Calendar, PlusCircle, CheckCircle, Award, AlertCircle } from 'lucide-react';

export const FacultyDashboard: React.FC = () => {
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [activeTab, setActiveTab] = useState<'sessions' | 'problems'>('sessions');

  // New Session State
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionKind, setSessionKind] = useState<'exam' | 'lab'>('exam');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');

  // New Problem State
  const [probTitle, setProbTitle] = useState('');
  const [probDesc, setProbDesc] = useState('');
  const [probTimeMs, setProbTimeMs] = useState(2000);
  const [probMemMib, setProbMemMib] = useState(256);
  const [testCaseIn, setTestCaseIn] = useState('2 3\n');
  const [testCaseOut, setTestCaseOut] = useState('5\n');

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [p, s] = await Promise.all([api.listProblems(), api.listLabSessions()]);
      setProblems(p);
      setLabSessions(s);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
    // Default open/close times
    const now = new Date();
    const future = new Date(now.getTime() + 4 * 60 * 60 * 1000);
    setOpensAt(now.toISOString().slice(0, 16));
    setClosesAt(future.toISOString().slice(0, 16));
  }, []);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await api.createLabSession({
        title: sessionTitle,
        kind: sessionKind,
        opens_at: new Date(opensAt).toISOString(),
        closes_at: new Date(closesAt).toISOString(),
      });
      setMessage(`Lab session '${sessionTitle}' created successfully!`);
      setSessionTitle('');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create lab session');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await api.createProblem({
        title: probTitle,
        description: probDesc,
        time_limit_ms: probTimeMs,
        memory_limit_mib: probMemMib,
        test_cases: [
          {
            case_no: 1,
            input_text: testCaseIn,
            expected_output: testCaseOut,
            is_sample: true,
          },
        ],
      });
      setMessage(`Problem '${probTitle}' created successfully!`);
      setProbTitle('');
      setProbDesc('');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create problem');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <FileCode className="w-5 h-5 text-indigo-400" />
          Faculty Lab & Problem Management
        </h1>
        <p className="text-xs text-slate-400 font-mono mt-0.5">
          Schedule exam slots to derive priority Need Class 1 / Need Class 2, and configure hidden test cases
        </p>
      </div>

      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 flex-shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <button
          onClick={() => setActiveTab('sessions')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'sessions'
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Calendar className="w-4 h-4" />
          Lab Sessions ({labSessions.length})
        </button>
        <button
          onClick={() => setActiveTab('problems')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
            activeTab === 'problems'
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Award className="w-4 h-4" />
          Evaluation Problems ({problems.length})
        </button>
      </div>

      {/* Lab Sessions View */}
      {activeTab === 'sessions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Session Form (5 cols) */}
          <div className="lg:col-span-5">
            <div className="glass-card p-5 border border-white/10 shadow-xl">
              <h2 className="font-bold text-slate-100 text-sm mb-1 flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-indigo-400" />
                Schedule New Session
              </h2>
              <p className="text-xs text-slate-400 mb-4">Exam slots receive highest scheduling priority (Class 1)</p>

              <form onSubmit={handleCreateSession} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Session Title</label>
                  <input
                    type="text"
                    required
                    value={sessionTitle}
                    onChange={(e) => setSessionTitle(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="e.g. CS302 Operating Systems Exam"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Session Kind</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSessionKind('exam')}
                      className={`p-2 rounded-lg text-xs font-mono font-bold border transition-all ${
                        sessionKind === 'exam'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-slate-900/40 text-slate-400 border-white/5 hover:bg-white/5'
                      }`}
                    >
                      EXAM (Class 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionKind('lab')}
                      className={`p-2 rounded-lg text-xs font-mono font-bold border transition-all ${
                        sessionKind === 'lab'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : 'bg-slate-900/40 text-slate-400 border-white/5 hover:bg-white/5'
                      }`}
                    >
                      LAB (Class 2)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Opens At</label>
                    <input
                      type="datetime-local"
                      required
                      value={opensAt}
                      onChange={(e) => setOpensAt(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Closes At</label>
                    <input
                      type="datetime-local"
                      required
                      value={closesAt}
                      onChange={(e) => setClosesAt(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 mt-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  {loading ? 'Creating...' : 'Schedule Session'}
                </button>
              </form>
            </div>
          </div>

          {/* Sessions List (7 cols) */}
          <div className="lg:col-span-7">
            <div className="glass-card p-5 border border-white/10 shadow-xl">
              <h2 className="font-bold text-slate-100 text-sm mb-4">Scheduled Sessions</h2>
              <div className="space-y-3">
                {labSessions.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No lab sessions scheduled yet.</p>
                ) : (
                  labSessions.map((s) => (
                    <div key={s.lab_session_id} className="p-4 rounded-xl bg-slate-900/40 border border-white/5 flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-semibold text-slate-200 text-xs">{s.title}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                            s.kind === 'exam'
                              ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                              : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                          }`}>
                            {s.kind} • Class {s.kind === 'exam' ? 1 : 2}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {new Date(s.opens_at).toLocaleString()} ➔ {new Date(s.closes_at).toLocaleTimeString()}
                        </div>
                      </div>

                      <span className={`text-[11px] font-mono px-2 py-1 rounded ${
                        s.is_active ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' : 'bg-slate-800 text-slate-400'
                      }`}>
                        {s.is_active ? 'Active Window' : 'Inactive'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Problems View */}
      {activeTab === 'problems' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Problem (6 cols) */}
          <div className="lg:col-span-6">
            <div className="glass-card p-5 border border-white/10 shadow-xl">
              <h2 className="font-bold text-slate-100 text-sm mb-1 flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-indigo-400" />
                Add Code Evaluation Problem
              </h2>
              <p className="text-xs text-slate-400 mb-4">Stages problem and reference test cases</p>

              <form onSubmit={handleCreateProblem} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Problem Title</label>
                  <input
                    type="text"
                    required
                    value={probTitle}
                    onChange={(e) => setProbTitle(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="e.g. Reverse a String"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Description</label>
                  <textarea
                    rows={3}
                    required
                    value={probDesc}
                    onChange={(e) => setProbDesc(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="Problem specification and input format..."
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Time Limit (ms)</label>
                    <input
                      type="number"
                      required
                      min="100"
                      max="10000"
                      value={probTimeMs}
                      onChange={(e) => setProbTimeMs(Number(e.target.value))}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Memory Limit (MiB)</label>
                    <input
                      type="number"
                      required
                      min="32"
                      max="2048"
                      value={probMemMib}
                      onChange={(e) => setProbMemMib(Number(e.target.value))}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Sample Input</label>
                    <textarea
                      rows={2}
                      value={testCaseIn}
                      onChange={(e) => setTestCaseIn(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Expected Output</label>
                    <textarea
                      rows={2}
                      value={testCaseOut}
                      onChange={(e) => setTestCaseOut(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  {loading ? 'Creating...' : 'Create Problem'}
                </button>
              </form>
            </div>
          </div>

          {/* Problems List (6 cols) */}
          <div className="lg:col-span-6">
            <div className="glass-card p-5 border border-white/10 shadow-xl">
              <h2 className="font-bold text-slate-100 text-sm mb-4">Active Problems</h2>
              <div className="space-y-3">
                {problems.map((p) => (
                  <div key={p.problem_id} className="p-4 rounded-xl bg-slate-900/40 border border-white/5">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-slate-200 text-xs">#{p.problem_id} {p.title}</span>
                      <span className="text-[11px] font-mono text-slate-400">{p.time_limit_ms}ms • {p.memory_limit_mib}MiB</span>
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-2">{p.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
