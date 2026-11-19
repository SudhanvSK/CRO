import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ProblemSummary, LabSessionItem } from '../../types';
import { formatTime24IST, formatDateTime24IST, normalizeDate } from '../../utils/formatters';
import {
  FileCode,
  Calendar,
  PlusCircle,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Users,
  Trash2,
  Eye,
  Plus,
  Cpu,
  Pencil,
  X
} from 'lucide-react';

interface ResourcePreset {
  id: string;
  name: string;
  cpu_milli: number;
  ram_mib: number;
  description: string;
}

const RESOURCE_PRESETS: ResourcePreset[] = [
  { id: 'standard', name: 'Standard Lab', cpu_milli: 2000, ram_mib: 2048, description: '2.0 Cores CPU • 2 GB RAM (Basic coding/scripting)' },
  { id: 'exam', name: 'Intermediate Exam', cpu_milli: 4000, ram_mib: 4096, description: '4.0 Cores CPU • 4 GB RAM (Medium multi-threading / tests)' },
  { id: 'heavy', name: 'Heavy Compute Lab', cpu_milli: 8000, ram_mib: 8192, description: '8.0 Cores CPU • 8 GB RAM (Complex algorithms / large sets)' },
  { id: 'ai', name: 'Data Science & AI Lab', cpu_milli: 12000, ram_mib: 16384, description: '12.0 Cores CPU • 16 GB RAM (Heavy matrix / ML workflows)' },
  { id: 'cluster', name: 'High-Performance Cluster', cpu_milli: 16000, ram_mib: 20480, description: '16.0 Cores CPU • 20 GB RAM (Peak concurrent cluster batch)' },
  { id: 'custom', name: 'Custom Resource Specification...', cpu_milli: 2000, ram_mib: 2048, description: 'Manually specify custom CPU and RAM limits' }
];

export const FacultyDashboard: React.FC = () => {
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [labSessions, setLabSessions] = useState<LabSessionItem[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'sessions' | 'problems' | 'students'>('sessions');

  // Selected problem for inline test-case inspection
  const [inspectProblemId, setInspectProblemId] = useState<number | null>(null);
  const [problemTestCases, setProblemTestCases] = useState<any[]>([]);

  // Add Test Case Form State (inline)
  const [newCaseNo, setNewCaseNo] = useState<number>(2);
  const [newCaseIn, setNewCaseIn] = useState('');
  const [newCaseOut, setNewCaseOut] = useState('');
  const [newCaseSample, setNewCaseSample] = useState(false);

  // New Student State
  const [newStudentId, setNewStudentId] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentEmail, setNewStudentEmail] = useState('');
  const [newStudentPassword, setNewStudentPassword] = useState('StudentPassword123');

  // Date helper utilities: Converts Date/ISO to local 'YYYY-MM-DDTHH:mm' string for datetime-local inputs
  const toLocalInputString = (dateVal: string | Date | undefined | null): string => {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '';
    const pad = (n: number) => n.toString().padStart(2, '0');
    const YYYY = d.getFullYear();
    const MM = pad(d.getMonth() + 1);
    const DD = pad(d.getDate());
    const hh = pad(d.getHours());
    const mm = pad(d.getMinutes());
    return `${YYYY}-${MM}-${DD}T${hh}:${mm}`;
  };

  const fromLocalInputToISO = (localStr: string): string | null => {
    if (!localStr || !localStr.trim()) return null;
    const d = new Date(localStr);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  };

  const getInitialStartTime = () => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    now.setHours(now.getHours() + 1);
    return toLocalInputString(now);
  };

  const getInitialEndTime = () => {
    const now = new Date();
    now.setMinutes(0, 0, 0);
    now.setHours(now.getHours() + 3);
    return toLocalInputString(now);
  };

  // New Session State
  const [sessionTitle, setSessionTitle] = useState('');
  const [sessionKind, setSessionKind] = useState<'exam' | 'lab'>('exam');
  const [opensAt, setOpensAt] = useState<string>(getInitialStartTime);
  const [closesAt, setClosesAt] = useState<string>(getInitialEndTime);
  const [sessionResourcePreset, setSessionResourcePreset] = useState<string>('standard');
  const [sessionCpuMilli, setSessionCpuMilli] = useState<number>(2000);
  const [sessionRamMib, setSessionRamMib] = useState<number>(2048);

  const handlePresetChange = (presetId: string) => {
    setSessionResourcePreset(presetId);
    const found = RESOURCE_PRESETS.find((p) => p.id === presetId);
    if (found && presetId !== 'custom') {
      setSessionCpuMilli(found.cpu_milli);
      setSessionRamMib(found.ram_mib);
    }
  };

  // New Problem State
  const [probTitle, setProbTitle] = useState('');
  const [probDesc, setProbDesc] = useState('');
  const [probTimeMs, setProbTimeMs] = useState(2000);
  const [probMemMib, setProbMemMib] = useState(256);
  const [testCaseIn, setTestCaseIn] = useState('2 3\n');
  const [testCaseOut, setTestCaseOut] = useState('5\n');

  // Edit Modals State
  const [editingProblem, setEditingProblem] = useState<ProblemSummary | null>(null);
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editingSession, setEditingSession] = useState<LabSessionItem | null>(null);
  const [editSessionTitle, setEditSessionTitle] = useState('');
  const [editSessionKind, setEditSessionKind] = useState<'exam' | 'lab'>('exam');
  const [editOpensAt, setEditOpensAt] = useState('');
  const [editClosesAt, setEditClosesAt] = useState('');
  const [editSessionResourcePreset, setEditSessionResourcePreset] = useState<string>('standard');
  const [editSessionCpuMilli, setEditSessionCpuMilli] = useState<number>(2000);
  const [editSessionRamMib, setEditSessionRamMib] = useState<number>(2048);

  const handleEditPresetChange = (presetId: string) => {
    setEditSessionResourcePreset(presetId);
    const found = RESOURCE_PRESETS.find((p) => p.id === presetId);
    if (found && presetId !== 'custom') {
      setEditSessionCpuMilli(found.cpu_milli);
      setEditSessionRamMib(found.ram_mib);
    }
  };
  const [editingTestCase, setEditingTestCase] = useState<{
    problemId: number;
    case_no: number;
    input_text: string;
    expected_output: string;
    is_sample: boolean;
  } | null>(null);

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

  const handleAddTestCase = async (e: React.FormEvent, problemId: number) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await api.addProblemTestCase(problemId, {
        case_no: newCaseNo,
        input_text: newCaseIn,
        expected_output: newCaseOut,
        is_sample: newCaseSample,
      });
      setMessage(`Test Case #${newCaseNo} added to Problem #${problemId}`);
      setNewCaseIn('');
      setNewCaseOut('');
      const updatedTcs = await api.listProblemTestCases(problemId);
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

  const handleUpdateTestCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTestCase) return;
    setLoading(true);
    try {
      await api.updateProblemTestCase(editingTestCase.problemId, editingTestCase.case_no, {
        input_text: editingTestCase.input_text,
        expected_output: editingTestCase.expected_output,
        is_sample: editingTestCase.is_sample,
      });
      setMessage(`Test Case #${editingTestCase.case_no} updated successfully`);
      const updatedTcs = await api.listProblemTestCases(editingTestCase.problemId);
      setProblemTestCases(updatedTcs);
      setEditingTestCase(null);
    } catch (err: any) {
      setError(err.message || 'Failed to update test case');
    } finally {
      setLoading(false);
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

  const handleUpdateProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProblem) return;
    setLoading(true);
    try {
      await api.updateProblem(editingProblem.problem_id, {
        title: editingProblem.title,
        description: editingProblem.description,
        time_limit_ms: editingProblem.time_limit_ms,
        memory_limit_mib: editingProblem.memory_limit_mib,
      });
      setMessage(`Problem #${editingProblem.problem_id} updated successfully`);
      setEditingProblem(null);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update problem');
    } finally {
      setLoading(false);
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

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setLoading(true);
    try {
      await api.updateUser(editingStudent.user_id, {
        full_name: editingStudent.full_name,
        email: editingStudent.email,
        password: editingStudent.password || undefined,
      });
      setMessage(`Student ${editingStudent.user_id} updated successfully`);
      setEditingStudent(null);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update student');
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

  const startEditingSession = (s: LabSessionItem) => {
    setEditingSession(s);
    setEditSessionTitle(s.title);
    setEditSessionKind(s.kind as any);
    setEditOpensAt(toLocalInputString(s.opens_at));
    setEditClosesAt(toLocalInputString(s.closes_at));

    const matchedPreset = RESOURCE_PRESETS.find(
      (p) => p.id !== 'custom' && p.cpu_milli === s.cpu_milli && p.ram_mib === s.ram_mib
    );
    if (matchedPreset) {
      setEditSessionResourcePreset(matchedPreset.id);
    } else {
      setEditSessionResourcePreset('custom');
    }
    setEditSessionCpuMilli(s.cpu_milli || 2000);
    setEditSessionRamMib(s.ram_mib || 2048);
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!sessionTitle.trim()) {
      setError('Please provide a title for the session.');
      return;
    }

    const startISO = fromLocalInputToISO(opensAt);
    const endISO = fromLocalInputToISO(closesAt);

    if (!startISO || !endISO) {
      setError('Please provide valid Start and End date/time values.');
      return;
    }

    if (new Date(endISO).getTime() <= new Date(startISO).getTime()) {
      setError('Session End Time must be strictly after Start Time (e.g. at least 30 minutes later).');
      return;
    }

    setLoading(true);
    try {
      await api.createLabSession({
        title: sessionTitle.trim(),
        kind: sessionKind,
        opens_at: startISO,
        closes_at: endISO,
        cpu_milli: sessionCpuMilli,
        ram_mib: sessionRamMib,
      });
      setMessage(`Lab session '${sessionTitle}' scheduled successfully!`);
      setSessionTitle('');
      setOpensAt(getInitialStartTime());
      setClosesAt(getInitialEndTime());
      setSessionResourcePreset('standard');
      setSessionCpuMilli(2000);
      setSessionRamMib(2048);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to create lab session');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSession) return;
    setError(null);

    if (!editSessionTitle.trim()) {
      setError('Session title cannot be empty.');
      return;
    }

    const startISO = fromLocalInputToISO(editOpensAt);
    const endISO = fromLocalInputToISO(editClosesAt);

    if (!startISO || !endISO) {
      setError('Please provide valid Start and End date/time values.');
      return;
    }

    if (new Date(endISO).getTime() <= new Date(startISO).getTime()) {
      setError('Session End Time must be strictly after Start Time.');
      return;
    }

    setLoading(true);
    try {
      await api.updateLabSession(editingSession.lab_session_id, {
        title: editSessionTitle.trim(),
        kind: editSessionKind,
        opens_at: startISO,
        closes_at: endISO,
        cpu_milli: editSessionCpuMilli,
        ram_mib: editSessionRamMib,
      });
      setMessage(`Session #${editingSession.lab_session_id} updated successfully`);
      setEditingSession(null);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to update session');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSession = async (sessionId: number, title: string) => {
    if (!window.confirm(`Delete Lab Session #${sessionId} (${title})?`)) return;
    try {
      await api.deleteLabSession(sessionId);
      setMessage(`Session #${sessionId} deleted successfully`);
      loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to delete session');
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

                <div className="space-y-2">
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

                  {/* Quick-Set Duration Presets */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <span className="text-[10px] text-slate-400 font-mono">Quick Duration:</span>
                    {[
                      { label: '+1h', hours: 1 },
                      { label: '+2h', hours: 2 },
                      { label: '+3h', hours: 3 },
                    ].map((dur) => (
                      <button
                        key={dur.hours}
                        type="button"
                        onClick={() => {
                          const base = opensAt ? new Date(opensAt) : new Date();
                          const validBase = isNaN(base.getTime()) ? new Date() : base;
                          setClosesAt(toLocalInputString(new Date(validBase.getTime() + dur.hours * 3600000)));
                        }}
                        className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 hover:bg-white/10 dark:hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white transition-colors"
                      >
                        {dur.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const tomorrow = new Date();
                        tomorrow.setDate(tomorrow.getDate() + 1);
                        tomorrow.setHours(9, 0, 0, 0);
                        const end = new Date(tomorrow);
                        end.setHours(12, 0, 0, 0);
                        setOpensAt(toLocalInputString(tomorrow));
                        setClosesAt(toLocalInputString(end));
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-300 transition-colors"
                    >
                      Tomorrow 09:00 - 12:00
                    </button>
                  </div>

                  {opensAt && closesAt && new Date(closesAt).getTime() <= new Date(opensAt).getTime() && (
                    <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                      <span>End time must be after Start time.</span>
                    </div>
                  )}
                </div>

                {/* Resource Allocation Dropdown */}
                <div className="space-y-2 pt-2 border-t border-white/5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                      Required Compute Resources
                    </label>
                    <span className="text-[10px] text-indigo-400 font-mono">
                      {(sessionCpuMilli / 1000).toFixed(1)} Cores • {(sessionRamMib / 1024).toFixed(1)} GB
                    </span>
                  </div>

                  <select
                    value={sessionResourcePreset}
                    onChange={(e) => handlePresetChange(e.target.value)}
                    className="glass-input w-full text-xs"
                  >
                    {RESOURCE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.cpu_milli}m CPU, {p.ram_mib} MiB RAM)
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400 dark:text-slate-400 text-slate-500 font-mono">
                    {RESOURCE_PRESETS.find((p) => p.id === sessionResourcePreset)?.description}
                  </p>

                  {sessionResourcePreset === 'custom' && (
                    <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-white/5 border border-white/10 animate-fade-in">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">CPU (milli-cores)</label>
                        <input
                          type="number"
                          min={500}
                          max={32000}
                          step={500}
                          value={sessionCpuMilli}
                          onChange={(e) => setSessionCpuMilli(Number(e.target.value))}
                          className="glass-input w-full text-xs font-mono"
                          placeholder="e.g. 2000"
                        />
                        <span className="text-[10px] text-slate-400 font-mono">{(sessionCpuMilli / 1000).toFixed(1)} CPU Cores</span>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">RAM (MiB)</label>
                        <input
                          type="number"
                          min={256}
                          max={65536}
                          step={256}
                          value={sessionRamMib}
                          onChange={(e) => setSessionRamMib(Number(e.target.value))}
                          className="glass-input w-full text-xs font-mono"
                          placeholder="e.g. 2048"
                        />
                        <span className="text-[10px] text-slate-400 font-mono">{(sessionRamMib / 1024).toFixed(1)} GB RAM</span>
                      </div>
                    </div>
                  )}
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
                          {formatDateTime24IST(s.opens_at)} ➔ {formatTime24IST(s.closes_at)}
                        </div>
                        <div className="text-[11px] text-indigo-400 dark:text-indigo-400 text-indigo-600 font-mono flex items-center gap-1.5 mt-1">
                          <Cpu className="w-3 h-3 flex-shrink-0" />
                          <span>
                            Allocated: <strong>{(((s.cpu_milli ?? 2000)) / 1000).toFixed(1)} Cores</strong> ({s.cpu_milli ?? 2000}m) • <strong>{(((s.ram_mib ?? 2048)) / 1024).toFixed(1)} GB</strong> ({s.ram_mib ?? 2048} MiB)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {(() => {
                          const now = new Date();
                          const opens = normalizeDate(s.opens_at) || new Date(s.opens_at);
                          const closes = normalizeDate(s.closes_at) || new Date(s.closes_at);

                          if (now > closes) {
                            return (
                              <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 font-bold">
                                Completed
                              </span>
                            );
                          } else if (now >= opens && now <= closes) {
                            return (
                              <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold animate-pulse">
                                Active Window
                              </span>
                            );
                          } else {
                            return (
                              <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30 font-bold">
                                Upcoming
                              </span>
                            );
                          }
                        })()}
                        <button
                          onClick={() => startEditingSession(s)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                          title="Edit session schedule"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteSession(s.lab_session_id, s.title)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          title="Delete session"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: PROBLEMS & TEST CASES (INLINE ACCORDION) */}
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
                      rows={2}
                      required
                      value={probDesc}
                      onChange={(e) => setProbDesc(e.target.value)}
                      className="glass-input w-full text-xs"
                      placeholder="Given array of integers, output reversed..."
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Time Limit (ms)</label>
                      <input
                        type="number"
                        min={100}
                        max={30000}
                        value={probTimeMs}
                        onChange={(e) => setProbTimeMs(Number(e.target.value))}
                        className="glass-input w-full text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 dark:text-slate-300 text-slate-700 mb-1">Memory Limit (MiB)</label>
                      <input
                        type="number"
                        min={16}
                        max={4096}
                        value={probMemMib}
                        onChange={(e) => setProbMemMib(Number(e.target.value))}
                        className="glass-input w-full text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white/5 border border-white/5 space-y-3">
                    <span className="text-[11px] font-semibold text-slate-300 block">Initial Sample Test Case</span>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Sample Input</label>
                      <textarea
                        rows={2}
                        value={testCaseIn}
                        onChange={(e) => setTestCaseIn(e.target.value)}
                        className="glass-input w-full text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Expected Output</label>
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

            {/* Problems List with Inline Test Cases Accordion (7 cols) */}
            <div className="lg:col-span-7">
              <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
                <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm mb-4">
                  Active Problems ({problems.length})
                </h2>
                <div className="space-y-4">
                  {problems.map((p) => {
                    const isExpanded = inspectProblemId === p.problem_id;
                    return (
                      <div
                        key={p.problem_id}
                        className={`rounded-xl border transition-all ${
                          isExpanded
                            ? 'bg-sky-500/5 border-sky-500/40 shadow-lg'
                            : 'bg-slate-900/40 dark:bg-slate-900/40 bg-slate-50 border-white/5 dark:border-white/5 border-slate-200'
                        }`}
                      >
                        {/* Problem Header Row */}
                        <div className="p-4">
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
                                className={`px-2.5 py-1 rounded-lg text-xs font-mono border flex items-center gap-1 transition-all ${
                                  isExpanded
                                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40 font-bold'
                                    : 'bg-sky-500/10 text-sky-400 border-sky-500/30 hover:bg-sky-500/20'
                                }`}
                              >
                                <Eye className="w-3.5 h-3.5" />
                                {isExpanded ? 'Hide Test Cases' : 'View Test Cases'}
                              </button>
                              <button
                                onClick={() => setEditingProblem({ ...p })}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                                title="Edit problem"
                              >
                                <Pencil className="w-3.5 h-3.5" />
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

                        {/* INLINE TEST CASES SECTION (DIRECTLY UNDER THIS PROBLEM) */}
                        {isExpanded && (
                          <div className="border-t border-sky-500/20 p-4 bg-slate-950/40 space-y-4 rounded-b-xl animate-fade-in">
                            <div className="flex items-center justify-between">
                              <h4 className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                                <Cpu className="w-3.5 h-3.5 text-sky-400" />
                                Test Cases for Problem #{p.problem_id} ({problemTestCases.length} total)
                              </h4>
                              <span className="text-[11px] text-slate-400 font-mono">
                                Sample cases are visible to students; hidden are private
                              </span>
                            </div>

                            {/* Existing Test Cases for this Problem */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {problemTestCases.length === 0 ? (
                                <p className="col-span-2 text-xs text-slate-500 text-center py-3">No test cases found.</p>
                              ) : (
                                problemTestCases.map((tc: any) => (
                                  <div
                                    key={tc.case_no}
                                    className="p-3 rounded-lg bg-slate-900/80 border border-white/10 space-y-2 text-xs"
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-slate-200">Case #{tc.case_no}</span>
                                      <div className="flex items-center gap-1.5">
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                          tc.is_sample
                                            ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                                            : 'bg-slate-700/40 text-slate-400'
                                        }`}>
                                          {tc.is_sample ? 'Sample' : 'Hidden Evaluation'}
                                        </span>
                                        <button
                                          onClick={() => setEditingTestCase({
                                            problemId: p.problem_id,
                                            case_no: tc.case_no,
                                            input_text: tc.input_text,
                                            expected_output: tc.expected_output,
                                            is_sample: tc.is_sample
                                          })}
                                          className="p-1 rounded text-slate-400 hover:text-sky-300"
                                          title="Edit test case"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                        <button
                                          onClick={() => handleDeleteTestCase(p.problem_id, tc.case_no)}
                                          className="p-1 rounded text-rose-400 hover:text-rose-300"
                                          title="Delete test case"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>

                                    <div>
                                      <span className="text-[10px] uppercase text-slate-500 font-semibold block">Input</span>
                                      <pre className="mt-0.5 p-2 rounded bg-black/40 text-slate-300 font-mono text-[11px] overflow-x-auto max-h-20 whitespace-pre-wrap">
                                        {tc.input_text || '<empty>'}
                                      </pre>
                                    </div>

                                    <div>
                                      <span className="text-[10px] uppercase text-slate-500 font-semibold block">Expected Output</span>
                                      <pre className="mt-0.5 p-2 rounded bg-black/40 text-emerald-400 font-mono text-[11px] overflow-x-auto max-h-20 whitespace-pre-wrap">
                                        {tc.expected_output || '<empty>'}
                                      </pre>
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>

                            {/* Add Test Case Form Directly Inside Problem */}
                            <form
                              onSubmit={(e) => handleAddTestCase(e, p.problem_id)}
                              className="pt-3 border-t border-white/5 space-y-3"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                                  <Plus className="w-3.5 h-3.5 text-sky-400" />
                                  Add Test Case to Problem #{p.problem_id}
                                </span>
                                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={newCaseSample}
                                    onChange={(e) => setNewCaseSample(e.target.checked)}
                                    className="rounded border-slate-700"
                                  />
                                  <span>Public Sample Case</span>
                                </label>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] text-slate-400 mb-0.5 font-mono">Case Input</label>
                                  <textarea
                                    rows={2}
                                    required
                                    value={newCaseIn}
                                    onChange={(e) => setNewCaseIn(e.target.value)}
                                    className="glass-input w-full text-xs font-mono"
                                    placeholder="e.g. 5 10\n"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-slate-400 mb-0.5 font-mono">Expected Output</label>
                                  <textarea
                                    rows={2}
                                    required
                                    value={newCaseOut}
                                    onChange={(e) => setNewCaseOut(e.target.value)}
                                    className="glass-input w-full text-xs font-mono"
                                    placeholder="e.g. 15\n"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-end">
                                <button
                                  type="submit"
                                  disabled={loading}
                                  className="tactile-btn tactile-btn-primary px-3 py-1.5 text-xs rounded-lg flex items-center gap-1.5 font-semibold"
                                >
                                  <Plus className="w-3 h-3" />
                                  {loading ? 'Adding...' : `Add Case #${newCaseNo}`}
                                </button>
                              </div>
                            </form>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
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
                      <th className="pb-2.5 text-right">Actions</th>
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
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setEditingStudent({ ...st })}
                              className="p-1 rounded text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 transition-colors"
                              title="Edit student details"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteStudent(st.user_id, st.full_name)}
                              className="p-1 rounded text-rose-400 hover:bg-rose-500/10 transition-colors"
                              title="Remove student"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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

      {/* ======================================================== */}
      {/* EDIT PROBLEM MODAL */}
      {/* ======================================================== */}
      {editingProblem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                <Pencil className="w-4 h-4 text-sky-400" />
                Edit Problem #{editingProblem.problem_id}
              </h3>
              <button onClick={() => setEditingProblem(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateProblem} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingProblem.title}
                  onChange={(e) => setEditingProblem({ ...editingProblem, title: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  value={editingProblem.description}
                  onChange={(e) => setEditingProblem({ ...editingProblem, description: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Time Limit (ms)</label>
                  <input
                    type="number"
                    min={100}
                    max={30000}
                    value={editingProblem.time_limit_ms}
                    onChange={(e) => setEditingProblem({ ...editingProblem, time_limit_ms: Number(e.target.value) })}
                    className="glass-input w-full text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Memory Limit (MiB)</label>
                  <input
                    type="number"
                    min={16}
                    max={4096}
                    value={editingProblem.memory_limit_mib}
                    onChange={(e) => setEditingProblem({ ...editingProblem, memory_limit_mib: Number(e.target.value) })}
                    className="glass-input w-full text-xs font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingProblem(null)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* EDIT TEST CASE MODAL */}
      {/* ======================================================== */}
      {editingTestCase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                <Pencil className="w-4 h-4 text-sky-400" />
                Edit Test Case #{editingTestCase.case_no} (Problem #{editingTestCase.problemId})
              </h3>
              <button onClick={() => setEditingTestCase(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateTestCase} className="space-y-3">
              <div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingTestCase.is_sample}
                    onChange={(e) => setEditingTestCase({ ...editingTestCase, is_sample: e.target.checked })}
                    className="rounded border-slate-700"
                  />
                  <span>Public Sample Test Case (visible to students)</span>
                </label>
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Standard Input</label>
                <textarea
                  rows={3}
                  required
                  value={editingTestCase.input_text}
                  onChange={(e) => setEditingTestCase({ ...editingTestCase, input_text: e.target.value })}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Expected Output</label>
                <textarea
                  rows={3}
                  required
                  value={editingTestCase.expected_output}
                  onChange={(e) => setEditingTestCase({ ...editingTestCase, expected_output: e.target.value })}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingTestCase(null)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Save Test Case
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* EDIT STUDENT MODAL */}
      {/* ======================================================== */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                <Pencil className="w-4 h-4 text-emerald-400" />
                Edit Student {editingStudent.user_id}
              </h3>
              <button onClick={() => setEditingStudent(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateStudent} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingStudent.full_name}
                  onChange={(e) => setEditingStudent({ ...editingStudent, full_name: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={editingStudent.email}
                  onChange={(e) => setEditingStudent({ ...editingStudent, email: e.target.value })}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Reset Password (leave blank to keep current)</label>
                <input
                  type="password"
                  placeholder="New password..."
                  value={editingStudent.password || ''}
                  onChange={(e) => setEditingStudent({ ...editingStudent, password: e.target.value })}
                  className="glass-input w-full text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Save Student
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* EDIT LAB SESSION MODAL */}
      {/* ======================================================== */}
      {editingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="glass-card w-full max-w-md p-6 border border-white/10 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
                <Pencil className="w-4 h-4 text-indigo-400" />
                Edit Session #{editingSession.lab_session_id}
              </h3>
              <button onClick={() => setEditingSession(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateSession} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Session Title</label>
                <input
                  type="text"
                  required
                  value={editSessionTitle}
                  onChange={(e) => setEditSessionTitle(e.target.value)}
                  className="glass-input w-full text-xs"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Session Type</label>
                <select
                  value={editSessionKind}
                  onChange={(e) => setEditSessionKind(e.target.value as any)}
                  className="glass-input w-full text-xs"
                >
                  <option value="exam">Examination (Need Class 1)</option>
                  <option value="lab">Standard Lab (Need Class 2)</option>
                </select>
              </div>
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">Start Time</label>
                    <input
                      type="datetime-local"
                      required
                      value={editOpensAt}
                      onChange={(e) => setEditOpensAt(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">End Time</label>
                    <input
                      type="datetime-local"
                      required
                      value={editClosesAt}
                      onChange={(e) => setEditClosesAt(e.target.value)}
                      className="glass-input w-full text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Quick Presets for editing */}
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <span className="text-[10px] text-slate-400 font-mono">Extend End Time:</span>
                  {[
                    { label: '+1h', hours: 1 },
                    { label: '+2h', hours: 2 },
                    { label: '+3h', hours: 3 },
                  ].map((dur) => (
                    <button
                      key={dur.hours}
                      type="button"
                      onClick={() => {
                        const base = editOpensAt ? new Date(editOpensAt) : new Date();
                        const validBase = isNaN(base.getTime()) ? new Date() : base;
                        setEditClosesAt(toLocalInputString(new Date(validBase.getTime() + dur.hours * 3600000)));
                      }}
                      className="px-2 py-0.5 rounded text-[10px] font-mono bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white transition-colors"
                    >
                      {dur.label}
                    </button>
                  ))}
                </div>

                {editOpensAt && editClosesAt && new Date(editClosesAt).getTime() <= new Date(editOpensAt).getTime() && (
                  <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                    <span>End time must be after Start time.</span>
                  </div>
                )}
              </div>

              {/* Resource Allocation Dropdown for Editing */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-indigo-400" />
                    Required Compute Resources
                  </label>
                  <span className="text-[10px] text-indigo-400 font-mono">
                    {(editSessionCpuMilli / 1000).toFixed(1)} Cores • {(editSessionRamMib / 1024).toFixed(1)} GB
                  </span>
                </div>

                <select
                  value={editSessionResourcePreset}
                  onChange={(e) => handleEditPresetChange(e.target.value)}
                  className="glass-input w-full text-xs"
                >
                  {RESOURCE_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.cpu_milli}m CPU, {p.ram_mib} MiB RAM)
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-400 font-mono">
                  {RESOURCE_PRESETS.find((p) => p.id === editSessionResourcePreset)?.description}
                </p>

                {editSessionResourcePreset === 'custom' && (
                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-white/5 border border-white/10 animate-fade-in">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">CPU (milli-cores)</label>
                      <input
                        type="number"
                        min={500}
                        max={32000}
                        step={500}
                        value={editSessionCpuMilli}
                        onChange={(e) => setEditSessionCpuMilli(Number(e.target.value))}
                        className="glass-input w-full text-xs font-mono"
                      />
                      <span className="text-[9px] text-slate-400 font-mono">{(editSessionCpuMilli / 1000).toFixed(1)} Cores</span>
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">RAM (MiB)</label>
                      <input
                        type="number"
                        min={256}
                        max={65536}
                        step={256}
                        value={editSessionRamMib}
                        onChange={(e) => setEditSessionRamMib(Number(e.target.value))}
                        className="glass-input w-full text-xs font-mono"
                      />
                      <span className="text-[9px] text-slate-400 font-mono">{(editSessionRamMib / 1024).toFixed(1)} GB</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingSession(null)}
                  className="tactile-btn tactile-btn-secondary px-3 py-1.5 text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="tactile-btn tactile-btn-primary px-4 py-1.5 text-xs rounded-xl font-semibold"
                >
                  Save Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};