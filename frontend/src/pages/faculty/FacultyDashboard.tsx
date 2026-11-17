import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import {
  FileCode,
  Calendar,
  PlusCircle,
  CheckCircle,
  AlertCircle,
  Users,
  Trash2,
  Eye,
  Plus,
  Cpu
} from 'lucide-react';

export const FacultyDashboard: React.FC = () => {
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'sessions' | 'problems' | 'students'>('sessions');

  // Selected problem for test-case inspection
  const [inspectProblemId, setInspectProblemId] = useState<number | null>(null);
  const [problemTestCases, setProblemTestCases] = useState<any[]>([]);

  // Add Test Case Form State
  const [newCaseNo, setNewCaseNo] = useState<number>(2);
  const [newCaseIn, setNewCaseIn] = useState('');
  const [newCaseOut, setNewCaseOut] = useState('');
  const [newCaseSample, setNewCaseSample] = useState(false);

  // New Student State
  const [newStudentId, setNewStudentId] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentEmail, setNewStudentEmail] = useState('');
  const [newStudentPassword, setNewStudentPassword] = useState('StudentPassword123');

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
      const [p, s, st] = await Promise.all([
        api.listProblems(),
        api.listLabSessions(),
        api.listUsers('student').catch(() => []),
      ]);
      setProblems(p);
      setLabSessions(s);
      setStudents(st);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
    const now = new Date();
    const future = new Date(now.getTime() + 4 * 60 * 60 * 1000);
    setOpensAt(now.toISOString().slice(0, 16));
    setClosesAt(future.toISOString().slice(0, 16));
  }, []);

  const handleInspectProblem = async (problemId: number) => {
    if (inspectProblemId === problemId) {
      setInspectProblemId(null);
      return;
    }
    setInspectProblemId(problemId);
    try {
      const tcs = await api.listProblemTestCases(problemId);
      setProblemTestCases(tcs);
      setNewCaseNo((tcs.length > 0 ? Math.max(...tcs.map((t: any) => t.case_no)) : 0) + 1);
    } catch (err: any) {
      setError(`Failed to load test cases: ${err.message}`);
    }
  };

  const handleAddTestCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectProblemId) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await api.addProblemTestCase(inspectProblemId, {
        case_no: newCaseNo,
        input_text: newCaseIn,
        expected_output: newCaseOut,
        is_sample: newCaseSample,
      });
      setMessage(`Test Case #${newCaseNo} added to Problem #${inspectProblemId}`);
      setNewCaseIn('');
      setNewCaseOut('');
      const updatedTcs = await api.listProblemTestCases(inspectProblemId);
      setProblemTestCases(updatedTcs);
      setNewCaseNo((updatedTcs.length > 0 ? Math.max(...updatedTcs.map((t: any) => t.case_no)) : 0) + 1);
    } catch (err: any) {
      setError(err.message || 'Failed to add test case');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTestCase = async (problemId: number, caseNo: number) => {
    if (!window.confirm(`Delete Test Case #${caseNo} from Problem #${problemId}?`)) return;
    try {
      await api.deleteProblemTestCase(problemId, caseNo);
      setMessage(`Test Case #${caseNo} deleted`);
      const updatedTcs = await api.listProblemTestCases(problemId);
      setProblemTestCases(updatedTcs);
    } catch (err: any) {
      setError(err.message || 'Failed to delete test case');
    }
  };

  const handleDeleteProblem = async (problemId: number, title: string) => {
    if (!window.confirm(`Delete Problem #${problemId} (${title}) and all its test cases?`)) return;
    try {
      await api.deleteProblem(problemId);
      setMessage(`Problem #${problemId} successfully deleted`);
      if (inspectProblemId === problemId) setInspectProblemId(null);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete problem');
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await api.createUser({
        user_id: newStudentId,
        role: 'student',
        full_name: newStudentName,
        email: newStudentEmail,
        password: newStudentPassword,
      });
      setMessage(`Student '${newStudentName}' (${newStudentId}) added to student roster!`);
      setNewStudentId('');
      setNewStudentName('');
      setNewStudentEmail('');
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to add student');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteStudent = async (userId: string, name: string) => {
    if (!window.confirm(`Remove student ${name} (${userId}) from roster?`)) return;
    try {
      await api.deleteUser(userId);
      setMessage(`Student ${name} (${userId}) removed from roster`);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to remove student');
    }
  };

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
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100 dark:text-slate-100 text-slate-900 flex items-center gap-2">
            <FileCode className="w-5 h-5 text-indigo-400" />
            Faculty Control Center
          </h1>
          <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 font-mono mt-0.5">
            Manage student rosters, create programming problems, upload test cases, and schedule lab sessions
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 p-1 glass-card border border-white/10 dark:border-white/10 border-slate-200">
          <button
            onClick={() => setActiveTab('sessions')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'sessions'
                ? 'bg-indigo-500/20 text-indigo-300 dark:text-indigo-300 text-indigo-800 border border-indigo-500/30'
                : 'text-slate-400 hover:text-white dark:hover:text-slate-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" /> Lab Sessions ({labSessions.length})
          </button>
          <button
            onClick={() => setActiveTab('problems')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'problems'
                ? 'bg-indigo-500/20 text-indigo-300 dark:text-indigo-300 text-indigo-800 border border-indigo-500/30'
                : 'text-slate-400 hover:text-white dark:hover:text-slate-900'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" /> Problems & Test Cases ({problems.length})
          </button>
          <button
            onClick={() => setActiveTab('students')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'students'
                ? 'bg-indigo-500/20 text-indigo-300 dark:text-indigo-300 text-indigo-800 border border-indigo-500/30'
                : 'text-slate-400 hover:text-white dark:hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Student Roster ({students.length})
          </button>
        </div>
      </div>

      {/* Notifications */}
      {message && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 dark:text-emerald-300 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 flex-shrink-0" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 dark:text-rose-300 text-rose-800 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 1: LAB & EXAM SESSIONS */}
      {/* ======================================================== */}
      {activeTab === 'sessions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
              <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-1 flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-indigo-400" />
                Schedule New Exam / Lab Session
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 mb-4">
                Enables priority admission for enrolled students (Need Class 1 & 2)
              </p>

              <form onSubmit={handleCreateSession} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Session Title</label>
                  <input
                    type="text"
                    required
                    value={sessionTitle}
                    onChange={(e) => setSessionTitle(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="e.g. CS201 Midterm Examination"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Session Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSessionKind('exam')}
                      className={`p-2.5 rounded-lg border text-xs font-semibold text-center transition-all ${
                        sessionKind === 'exam'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 shadow-sm'
                          : 'bg-white/5 text-slate-400 border-white/10'
                      }`}
                    >
                      Examination (Class 1)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionKind('lab')}
                      className={`p-2.5 rounded-lg border text-xs font-semibold text-center transition-all ${
                        sessionKind === 'lab'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                          : 'bg-white/5 text-slate-400 border-white/10'
                      }`}
                    >
                      Standard Lab (Class 2)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Start Time</label>
                    <input
                      type="datetime-local"
                      required
                      value={opensAt}
                      onChange={(e) => setOpensAt(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">End Time</label>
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
                  className="tactile-btn tactile-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  {loading ? 'Scheduling...' : 'Schedule Session'}
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
              <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-4">Scheduled Sessions</h2>
              <div className="space-y-3">
                {labSessions.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">No lab sessions scheduled yet.</p>
                ) : (
                  labSessions.map((s) => (
                    <div key={s.lab_session_id} className="p-4 rounded-xl bg-slate-900/40 dark:bg-slate-900/40 bg-slate-50 border border-white/5 dark:border-white/5 border-slate-200 flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-900 text-xs">{s.title}</span>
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

      {/* ======================================================== */}
      {/* TAB 2: PROBLEMS & TEST CASES */}
      {/* ======================================================== */}
      {activeTab === 'problems' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Create Problem (5 cols) */}
            <div className="lg:col-span-5">
              <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
                <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-1 flex items-center gap-2">
                  <PlusCircle className="w-4 h-4 text-indigo-400" />
                  Add Code Evaluation Problem
                </h2>
                <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 mb-4">Stages problem and reference test cases</p>

                <form onSubmit={handleCreateProblem} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Problem Title</label>
                    <input
                      type="text"
                      required
                      value={probTitle}
                      onChange={(e) => setProbTitle(e.target.value)}
                      className="glass-input w-full text-xs"
                      placeholder="e.g. Reverse an Array"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Description</label>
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
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Time Limit (ms)</label>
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
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Memory Limit (MiB)</label>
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

                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/5 dark:border-white/5 border-slate-200">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Sample Input</label>
                      <textarea
                        rows={2}
                        value={testCaseIn}
                        onChange={(e) => setTestCaseIn(e.target.value)}
                        className="glass-input w-full text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Expected Output</label>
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

            {/* Problems List (7 cols) */}
            <div className="lg:col-span-7">
              <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
                <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-4">
                  Active Problems ({problems.length})
                </h2>
                <div className="space-y-3">
                  {problems.map((p) => (
                    <div
                      key={p.problem_id}
                      className={`p-4 rounded-xl border transition-all ${
                        inspectProblemId === p.problem_id
                          ? 'bg-sky-500/10 border-sky-500/40 shadow-sm'
                          : 'bg-slate-900/40 dark:bg-slate-900/40 bg-slate-50 border-white/5 dark:border-white/5 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div>
                          <span className="font-bold text-slate-200 dark:text-slate-200 text-slate-900 text-xs">
                            #{p.problem_id} {p.title}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 block mt-0.5">
                            Limits: {p.time_limit_ms}ms • {p.memory_limit_mib}MiB • Created by: {p.created_by}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => handleInspectProblem(p.problem_id)}
                            className="px-2.5 py-1 rounded-lg text-xs font-mono border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {inspectProblemId === p.problem_id ? 'Hide Cases' : 'View Cases'}
                          </button>
                          <button
                            onClick={() => handleDeleteProblem(p.problem_id, p.title)}
                            className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Delete problem"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 line-clamp-2">{p.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Test Case Inspection & Management Panel */}
          {inspectProblemId && (
            <div className="glass-card p-5 border border-sky-500/30 shadow-2xl animate-in fade-in duration-150 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/10 dark:border-white/10 border-slate-200">
                <div className="flex items-center gap-2">
                  <Eye className="w-5 h-5 text-sky-400" />
                  <h3 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm">
                    Test Cases for Problem #{inspectProblemId} ({problemTestCases.length} total)
                  </h3>
                </div>
                <button
                  onClick={() => setInspectProblemId(null)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>

              {/* Existing Test Cases Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {problemTestCases.map((tc) => (
                  <div key={tc.case_no} className="p-3.5 rounded-xl bg-slate-900/60 dark:bg-slate-900/60 bg-white border border-white/10 dark:border-white/10 border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-200 dark:text-slate-200 text-slate-900 flex items-center gap-1.5">
                        Test Case #{tc.case_no}
                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                          tc.is_sample ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'
                        }`}>
                          {tc.is_sample ? 'SAMPLE' : 'HIDDEN EVAL'}
                        </span>
                      </span>
                      <button
                        onClick={() => handleDeleteTestCase(inspectProblemId, tc.case_no)}
                        className="text-rose-400 hover:bg-rose-500/10 p-1 rounded"
                        title="Delete test case"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1 font-mono text-[11px]">
                      <span className="text-slate-400 block text-[10px] uppercase font-semibold">Standard Input:</span>
                      <pre className="p-2 rounded bg-black/40 border border-white/5 text-slate-200 overflow-x-auto whitespace-pre-wrap">
                        {tc.input_text || '(Empty input)'}
                      </pre>
                      <span className="text-slate-400 block text-[10px] uppercase font-semibold">Expected Output:</span>
                      <pre className="p-2 rounded bg-black/40 border border-white/5 text-emerald-400 overflow-x-auto whitespace-pre-wrap">
                        {tc.expected_output || '(Empty output)'}
                      </pre>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add New Test Case to this problem */}
              <div className="p-4 rounded-xl bg-slate-900/40 dark:bg-slate-900/40 bg-slate-50 border border-white/10 dark:border-white/10 border-slate-200 space-y-3">
                <span className="font-bold text-xs text-slate-200 dark:text-slate-200 text-slate-900 flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-emerald-400" />
                  Add Additional Test Case to Problem #{inspectProblemId}
                </span>

                <form onSubmit={handleAddTestCase} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Case Number</label>
                      <input
                        type="number"
                        required
                        value={newCaseNo}
                        onChange={(e) => setNewCaseNo(Number(e.target.value))}
                        className="glass-input w-full text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center gap-2 pt-6">
                      <input
                        type="checkbox"
                        id="newCaseSample"
                        checked={newCaseSample}
                        onChange={(e) => setNewCaseSample(e.target.checked)}
                        className="rounded border-slate-700"
                      />
                      <label htmlFor="newCaseSample" className="text-xs text-slate-300 dark:text-slate-300 text-slate-700">
                        Public Sample Case (visible to students before submission)
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Standard Input</label>
                      <textarea
                        rows={2}
                        required
                        value={newCaseIn}
                        onChange={(e) => setNewCaseIn(e.target.value)}
                        className="glass-input w-full text-xs font-mono"
                        placeholder="e.g. 10 20\n"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Expected Output</label>
                      <textarea
                        rows={2}
                        required
                        value={newCaseOut}
                        onChange={(e) => setNewCaseOut(e.target.value)}
                        className="glass-input w-full text-xs font-mono"
                        placeholder="e.g. 30\n"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="tactile-btn tactile-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-2"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {loading ? 'Adding Test Case...' : 'Append Test Case to Problem'}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: STUDENT ROSTER MANAGEMENT */}
      {/* ======================================================== */}
      {activeTab === 'students' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Add Student Form (5 cols) */}
          <div className="lg:col-span-5">
            <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
              <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-1 flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                Enroll Student into Roster
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 mb-4">
                Registers new student credentials for exam & lab cluster access
              </p>

              <form onSubmit={handleCreateStudent} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Student University ID / USN</label>
                  <input
                    type="text"
                    required
                    value={newStudentId}
                    onChange={(e) => setNewStudentId(e.target.value)}
                    className="glass-input w-full text-xs font-mono"
                    placeholder="e.g. 01FE24BCS200"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Student Full Name</label>
                  <input
                    type="text"
                    required
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="e.g. Priya Sharma"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">University Email</label>
                  <input
                    type="email"
                    required
                    value={newStudentEmail}
                    onChange={(e) => setNewStudentEmail(e.target.value)}
                    className="glass-input w-full text-xs"
                    placeholder="e.g. priya@kletech.ac.in"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Initial Password</label>
                  <input
                    type="text"
                    required
                    value={newStudentPassword}
                    onChange={(e) => setNewStudentPassword(e.target.value)}
                    className="glass-input w-full text-xs font-mono"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <PlusCircle className="w-4 h-4" />
                  {loading ? 'Adding Student...' : 'Add Student to Cluster'}
                </button>
              </form>
            </div>
          </div>

          {/* Student Roster Table (7 cols) */}
          <div className="lg:col-span-7">
            <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
              <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-4">
                Registered Students ({students.length})
              </h2>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-white/10 dark:border-white/10 border-slate-200 text-slate-400 uppercase text-[11px]">
                      <th className="pb-2.5">Student ID</th>
                      <th className="pb-2.5">Name</th>
                      <th className="pb-2.5">Email</th>
                      <th className="pb-2.5 text-center">Submissions</th>
                      <th className="pb-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 dark:divide-white/5 divide-slate-200">
                    {students.map((st) => (
                      <tr key={st.user_id} className="hover:bg-white/5">
                        <td className="py-2.5 font-bold text-sky-400">{st.user_id}</td>
                        <td className="py-2.5 text-slate-200 dark:text-slate-200 text-slate-900 font-sans">{st.full_name}</td>
                        <td className="py-2.5 text-slate-400 text-[11px]">{st.email}</td>
                        <td className="py-2.5 text-center">
                          <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300 font-bold">
                            {st.job_count} jobs
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            onClick={() => handleDeleteStudent(st.user_id, st.full_name)}
                            className="p-1 rounded text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Remove student"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
