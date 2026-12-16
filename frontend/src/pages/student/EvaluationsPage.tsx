import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../services/api';
import { CodeEditor } from '../../components/common/CodeEditor';
import {
  EvaluationStartProblem,
  EvaluationStartResponse,
  JobDetail,
  LabSessionItem,
  LeaderboardEntry,
  User,
} from '../../types';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cpu,
  Download,
  Lock,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Terminal,
  Trophy,
  Unlock,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';

interface EvaluationsPageProps {
  user: User;
}

const DEFAULT_TEMPLATES: Record<string, string> = {
  python: `# Write your solution in Python 3\nimport sys\n\ndef solve():\n    data = sys.stdin.read().strip().split()\n    if not data:\n        return\n    # TODO: Implement logic\n    print(data[0])\n\nif __name__ == '__main__':\n    solve()\n`,
  cpp: `#include <iostream>\n#define ll long long\nusing namespace std;\nint main(void) {\n    ios::sync_with_stdio(false);\n    cin.tie(NULL);\n   /*code*/\n    return 0;\n}\n`,
  c: `#include <stdio.h>\n\nint main() {\n    // TODO: Implement logic\n    return 0;\n}\n`,
  java: `import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // TODO: Implement logic\n    }\n}\n`,
};

function formatIst24(isoStr?: string | null): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return isoStr;
  }
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const EvaluationsPage: React.FC<EvaluationsPageProps> = ({ user }) => {
  const [sessions, setSessions] = useState<LabSessionItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Active Exam Workspace State
  const [activeEval, setActiveEval] = useState<EvaluationStartResponse | null>(null);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(null);

  // Per-problem drafts (keyed by `${sessionId}_${problemId}`)
  const [codeDrafts, setCodeDrafts] = useState<Record<string, string>>({});
  const [langDrafts, setLangDrafts] = useState<Record<string, string>>({});
  const [lastSubmittedCode, setLastSubmittedCode] = useState<Record<number, string>>({});

  // Timer & Proctoring State
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [strikes, setStrikes] = useState<number>(0);
  const [maxStrikes, setMaxStrikes] = useState<number>(3);
  const [evalLocked, setEvalLocked] = useState<boolean>(false);
  const [evalStatus, setEvalStatus] = useState<string>('in_progress');
  const [isDisqualifiedSuspended, setIsDisqualifiedSuspended] = useState<boolean>(false);
  const [proctorWarning, setProctorWarning] = useState<string | null>(null);
  const [clipboardBlockedMsg, setClipboardBlockedMsg] = useState<string | null>(null);

  // Run Public Samples, Custom Input & Submission State
  const [runningSamples, setRunningSamples] = useState(false);
  const [sampleRunOutput, setSampleRunOutput] = useState<any | null>(null);
  const [customStdinDrafts, setCustomStdinDrafts] = useState<Record<string, string>>({});
  const [runningCustom, setRunningCustom] = useState(false);
  const [customRunOutput, setCustomRunOutput] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeJob, setActiveJob] = useState<JobDetail | null>(null);

  // Modal State for Student History / Leaderboard / Complexity Report
  const [modalKind, setModalKind] = useState<'leaderboard' | 'report' | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalSessionTitle, setModalSessionTitle] = useState<string>('');
  const [modalSessionId, setModalSessionId] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [studentReport, setStudentReport] = useState<any | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<number | null>(null);

  // Refs for anti-refresh false strike, disconnect protection, deduplication & auto-submit
  const clockOffsetRef = useRef<number>(0);
  const closesAtMsRef = useRef<number>(0);
  const lastStrikeTsRef = useRef<number>(0);
  const lastNetworkChangeTsRef = useRef<number>(0);
  const serverReachableRef = useRef<boolean>(navigator.onLine);
  const isUnloadingRef = useRef<boolean>(false);
  const pendingStrikeTimerRef = useRef<number | null>(null);
  const autoSubmitTriggeredRef = useRef<boolean>(false);
  const autoResumedRef = useRef<boolean>(false);

  // Auto-dismiss transient acknowledgements & warnings after 4s
  useEffect(() => {
    if (!bannerMsg) return;
    const t = setTimeout(() => setBannerMsg(null), 4000);
    return () => clearTimeout(t);
  }, [bannerMsg]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (!proctorWarning) return;
    const t = setTimeout(() => setProctorWarning(null), 4500);
    return () => clearTimeout(t);
  }, [proctorWarning]);

  const loadSessions = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await api.listLabSessions();
      // Proctored Evaluations tab tracks Exam sessions ONLY (normal 'lab' sessions run in Code Arena)
      setSessions(list.filter((s) => s.kind === 'exam'));
    } catch (err: any) {
      if (navigator.onLine) {
        setError(err.message || 'Failed to load evaluations');
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
    const timer = setInterval(loadSessions, 15000);
    return () => clearInterval(timer);
  }, [loadSessions]);

  // Network connectivity listener & seamless evaluation resume on reconnect (NO strikes during disconnects)
  useEffect(() => {
    const cancelStrikeTimer = () => {
      if (pendingStrikeTimerRef.current !== null) {
        clearTimeout(pendingStrikeTimerRef.current);
        pendingStrikeTimerRef.current = null;
      }
    };

    const handleOnline = async () => {
      lastNetworkChangeTsRef.current = Date.now();
      serverReachableRef.current = true;
      setIsOnline(true);
      cancelStrikeTimer();
      loadSessions();
      if (activeEval) {
        setBannerMsg('Connection restored — continuing your evaluation seamlessly.');
        try {
          const refreshed = await api.startEvaluation(activeEval.session.lab_session_id);
          const serverMs = new Date(refreshed.server_now).getTime();
          const closeMs = new Date(refreshed.closes_at).getTime();
          clockOffsetRef.current = serverMs - Date.now();
          closesAtMsRef.current = closeMs;
          setRemainingSeconds(refreshed.remaining_seconds);
          setStrikes(refreshed.eval.tab_switch_strikes || 0);
          setEvalLocked(Boolean(refreshed.eval.locked));
          setEvalStatus(refreshed.eval.status || 'in_progress');
          setIsDisqualifiedSuspended(Boolean(refreshed.eval.is_disqualified_active));
        } catch {
          // ignore transient blip while link settles
        }
      }
    };

    const handleOffline = () => {
      lastNetworkChangeTsRef.current = Date.now();
      serverReachableRef.current = false;
      setIsOnline(false);
      cancelStrikeTimer();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [activeEval, loadSessions]);

  // Periodic server reachability check during active exam (catches dead LAN/Wi-Fi even if navigator.onLine stays true)
  useEffect(() => {
    if (!activeEval || evalLocked) return;
    const probe = async () => {
      if (!navigator.onLine) {
        serverReachableRef.current = false;
        setIsOnline(false);
        return;
      }
      try {
        const res = await fetch('/api/system/info', { cache: 'no-store' });
        if (res.ok) {
          if (!serverReachableRef.current) {
            lastNetworkChangeTsRef.current = Date.now();
            setBannerMsg('Server connection restored — continuing your evaluation.');
          }
          serverReachableRef.current = true;
          setIsOnline(true);
        } else {
          lastNetworkChangeTsRef.current = Date.now();
          serverReachableRef.current = false;
          setIsOnline(false);
        }
      } catch {
        lastNetworkChangeTsRef.current = Date.now();
        serverReachableRef.current = false;
        setIsOnline(false);
      }
    };
    const id = setInterval(probe, 5000);
    return () => clearInterval(id);
  }, [activeEval, evalLocked]);

  const currentProblem: EvaluationStartProblem | null = useMemo(() => {
    if (!activeEval || activeEval.problems.length === 0) return null;
    return (
      activeEval.problems.find((p) => p.problem_id === selectedProblemId) ||
      activeEval.problems[0]
    );
  }, [activeEval, selectedProblemId]);

  const draftKey = useMemo(() => {
    if (!activeEval || !currentProblem) return '';
    return `${activeEval.session.lab_session_id}_${currentProblem.problem_id}`;
  }, [activeEval, currentProblem]);

  const activeLang = (draftKey && langDrafts[draftKey]) || 'python';
  const activeCode =
    draftKey && codeDrafts[draftKey] !== undefined
      ? codeDrafts[draftKey]
      : DEFAULT_TEMPLATES[activeLang] || '';
  const activeCustomStdin = (draftKey && customStdinDrafts[draftKey]) || '';

  const updateCustomStdin = (val: string) => {
    if (!draftKey || evalLocked) return;
    setCustomStdinDrafts((prev) => ({ ...prev, [draftKey]: val }));
    try {
      localStorage.setItem(`cro_eval_custom_${draftKey}`, val);
    } catch {
      // ignore storage quota errors
    }
  };

  const updateCode = (val: string) => {
    if (!draftKey || evalLocked) return;
    setCodeDrafts((prev) => ({ ...prev, [draftKey]: val }));
    try {
      localStorage.setItem(`cro_eval_code_${draftKey}`, val);
    } catch {
      // ignore storage quota errors
    }
  };

  const updateLang = (newLang: string) => {
    if (!draftKey || evalLocked) return;
    setLangDrafts((prev) => ({ ...prev, [draftKey]: newLang }));
    try {
      localStorage.setItem(`cro_eval_lang_${draftKey}`, newLang);
    } catch {
      // ignore storage quota errors
    }
    const existing = codeDrafts[draftKey];
    const isDefaultOld =
      !existing ||
      Object.values(DEFAULT_TEMPLATES).some((tpl) => tpl.trim() === existing.trim());
    if (isDefaultOld) {
      const tpl = DEFAULT_TEMPLATES[newLang] || '';
      updateCode(tpl);
    }
  };

  const openLeaderboardModal = async (sessionId: number, title: string) => {
    setError(null);
    setModalKind('leaderboard');
    setModalSessionId(sessionId);
    setModalSessionTitle(title);
    setModalLoading(true);
    try {
      const res = await api.getSessionLeaderboard(sessionId);
      setLeaderboard(res.leaderboard || []);
    } catch (err: any) {
      setError(err.message || 'Unable to load leaderboard.');
      setModalKind(null);
    } finally {
      setModalLoading(false);
    }
  };

  const openReportModal = async (sessionId: number, title: string) => {
    setError(null);
    setModalKind('report');
    setModalSessionId(sessionId);
    setModalSessionTitle(title);
    setModalLoading(true);
    setStudentReport(null);
    try {
      const data = await api.getStudentReport(sessionId);
      setStudentReport(data);
    } catch (err: any) {
      setError(err.message || 'Unable to load your evaluation report.');
      setModalKind(null);
    } finally {
      setModalLoading(false);
    }
  };

  const handleOpenEvaluation = async (sessionId: number) => {
    setError(null);
    setBannerMsg(null);
    setProctorWarning(null);
    setSampleRunOutput(null);
    setCustomRunOutput(null);
    setActiveJob(null);
    autoSubmitTriggeredRef.current = false;

    try {
      const data = await api.startEvaluation(sessionId);
      const serverMs = new Date(data.server_now).getTime();
      const closeMs = new Date(data.closes_at).getTime();
      clockOffsetRef.current = serverMs - Date.now();
      closesAtMsRef.current = closeMs;

      setActiveEval(data);
      setRemainingSeconds(data.remaining_seconds);
      setStrikes(data.eval.tab_switch_strikes || 0);
      setMaxStrikes(data.eval.max_tab_switches || 3);
      setEvalLocked(Boolean(data.eval.locked));
      setEvalStatus(data.eval.status || 'in_progress');
      setIsDisqualifiedSuspended(Boolean(data.eval.is_disqualified_active));

      if (!data.eval.is_disqualified_active) {
        try {
          if (!data.eval.locked) {
            sessionStorage.setItem(`cro_active_eval_${user.user_id}`, String(sessionId));
          } else {
            sessionStorage.removeItem(`cro_active_eval_${user.user_id}`);
          }
        } catch {
          // ignore storage errors
        }
        const loadedCodes: Record<string, string> = {};
        const loadedLangs: Record<string, string> = {};
        const loadedCustom: Record<string, string> = {};
        data.problems.forEach((p) => {
          const k = `${sessionId}_${p.problem_id}`;
          const savedCode = localStorage.getItem(`cro_eval_code_${k}`);
          if (savedCode !== null) {
            loadedCodes[k] = savedCode;
          }
          const savedLang = localStorage.getItem(`cro_eval_lang_${k}`);
          if (savedLang) {
            loadedLangs[k] = savedLang;
          }
          const savedCustom = localStorage.getItem(`cro_eval_custom_${k}`);
          if (savedCustom !== null) {
            loadedCustom[k] = savedCustom;
          }
        });
        if (Object.keys(loadedCodes).length > 0) {
          setCodeDrafts((prev) => ({ ...prev, ...loadedCodes }));
        }
        if (Object.keys(loadedLangs).length > 0) {
          setLangDrafts((prev) => ({ ...prev, ...loadedLangs }));
        }
        if (Object.keys(loadedCustom).length > 0) {
          setCustomStdinDrafts((prev) => ({ ...prev, ...loadedCustom }));
        }
        if (data.problems.length > 0) {
          setSelectedProblemId((prev) =>
            prev && data.problems.some((p) => p.problem_id === prev) ? prev : data.problems[0].problem_id
          );
        }
      } else {
        try {
          sessionStorage.removeItem(`cro_active_eval_${user.user_id}`);
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      setError(err.message || 'Unable to start evaluation.');
    }
  };

  // Live countdown timer synced with server_now -> auto-submits when hitting 0
  useEffect(() => {
    if (!activeEval || evalLocked) return;

    const tick = async () => {
      const estimatedNow = Date.now() + clockOffsetRef.current;
      const secs = Math.max(0, Math.floor((closesAtMsRef.current - estimatedNow) / 1000));
      setRemainingSeconds(secs);

      if (secs <= 0 && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        const sid = activeEval.session.lab_session_id;
        if (currentProblem) {
          const dk = `${sid}_${currentProblem.problem_id}`;
          const draft = codeDrafts[dk];
          if (draft && draft.trim() && lastSubmittedCode[currentProblem.problem_id] !== draft) {
            try {
              await api.submitJob({
                workload_type: 'code_eval',
                problem_id: currentProblem.problem_id,
                lab_session_id: sid,
                cpu_milli: activeEval.session.per_job_cpu_milli || 500,
                ram_mib: activeEval.session.per_job_ram_mib || 256,
                vram_mib: activeEval.session.per_job_vram_mib || 0,
                time_limit_s: Math.max(2, Math.ceil(currentProblem.time_limit_ms / 1000) + 2),
                source_code: draft,
                language: langDrafts[dk] || 'python',
              });
            } catch {
              // ignore if exact second passed window
            }
          }
        }
        try {
          const fin = await api.finishEvaluation(sid, true);
          setEvalLocked(true);
          setEvalStatus(fin.status || 'auto_submitted');
          try { sessionStorage.removeItem(`cro_active_eval_${user.user_id}`); } catch {}
          setBannerMsg('Evaluation time expired (00:00:00). Your evaluation has been automatically submitted.');
          loadSessions();
          openReportModal(sid, activeEval.session.title);
        } catch (err: any) {
          setError(err.message || 'Auto-submission finalized.');
          setEvalLocked(true);
        }
      }
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeEval, evalLocked, currentProblem, codeDrafts, langDrafts, lastSubmittedCode, loadSessions]);

  // Auto-resume an in-progress active exam seamlessly after browser refresh or reconnect
  useEffect(() => {
    if (autoResumedRef.current || activeEval || sessions.length === 0) return;
    autoResumedRef.current = true;
    try {
      const savedIdStr = sessionStorage.getItem(`cro_active_eval_${user.user_id}`);
      if (!savedIdStr) return;
      const sid = Number(savedIdStr);
      const match = sessions.find(
        (s) =>
          s.lab_session_id === sid &&
          s.status_label === 'ACTIVE' &&
          s.student_eval?.status !== 'disqualified' &&
          s.student_eval?.status !== 'submitted' &&
          s.student_eval?.status !== 'auto_submitted'
      );
      if (match) {
        handleOpenEvaluation(sid);
      } else {
        sessionStorage.removeItem(`cro_active_eval_${user.user_id}`);
      }
    } catch {
      // ignore storage errors
    }
  }, [sessions, activeEval, user.user_id]);

  // Tab-Switch & External-Window Lock:
  // - Counts ONLY when browser tab is switched (document.hidden) or external window stays focused while online & server reachable.
  // - NEVER counts strikes on page refresh (F5/Ctrl+R/beforeunload/Reload), Wi-Fi disconnects, or reconnecting in Wi-Fi panel.
  useEffect(() => {
    if (!activeEval || evalLocked || evalStatus !== 'in_progress' || isDisqualifiedSuspended) return;
    const sessionId = activeEval.session.lab_session_id;
    const mountTs = Date.now();
    isUnloadingRef.current = false;

    const cancelPendingTimerOnly = () => {
      if (pendingStrikeTimerRef.current !== null) {
        clearTimeout(pendingStrikeTimerRef.current);
        pendingStrikeTimerRef.current = null;
      }
    };

    const markUnloadingAndCancel = () => {
      isUnloadingRef.current = true;
      cancelPendingTimerOnly();
    };

    const handleReloadKey = (e: KeyboardEvent) => {
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
        markUnloadingAndCancel();
      }
    };

    const checkServerReachable = async (): Promise<boolean> => {
      if (!navigator.onLine) return false;
      try {
        const res = await fetch('/api/system/info', { cache: 'no-store' });
        const ok = res.ok;
        serverReachableRef.current = ok;
        if (!ok) setIsOnline(false);
        return ok;
      } catch {
        serverReachableRef.current = false;
        setIsOnline(false);
        return false;
      }
    };

    const commitStrike = async (reason: string) => {
      const now = Date.now();
      if (isUnloadingRef.current || now - mountTs < 1500) return;
      if (!navigator.onLine || !serverReachableRef.current || now - lastNetworkChangeTsRef.current < 12000) {
        return;
      }
      if (now - lastStrikeTsRef.current < 2000) {
        return; // 1 switch = strictly 1 strike
      }

      const reachable = await checkServerReachable();
      if (!reachable || isUnloadingRef.current || !navigator.onLine) {
        return;
      }

      lastStrikeTsRef.current = Date.now();
      try {
        const res = await api.recordTabStrike(sessionId, reason);
        setStrikes(res.tab_switch_strikes);
        setMaxStrikes(res.max_tab_switches);
        setProctorWarning(res.message);
        if (res.locked) {
          setEvalLocked(true);
          setEvalStatus(res.status || 'disqualified');
          try {
            sessionStorage.removeItem(`cro_active_eval_${user.user_id}`);
          } catch {
            // ignore
          }
          if (res.status === 'disqualified') {
            setIsDisqualifiedSuspended(true);
          }
          loadSessions();
        }
      } catch {
        // Connectivity failure — do not penalize as tab switch
        lastNetworkChangeTsRef.current = Date.now();
        serverReachableRef.current = false;
        setIsOnline(false);
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        cancelPendingTimerOnly();
        return;
      }
      if (isUnloadingRef.current || Date.now() - mountTs < 1500) return;
      if (!navigator.onLine || !serverReachableRef.current) return;

      cancelPendingTimerOnly();
      pendingStrikeTimerRef.current = window.setTimeout(() => {
        pendingStrikeTimerRef.current = null;
        if (document.hidden && !isUnloadingRef.current) {
          commitStrike('Switched away from exam browser tab');
        }
      }, 450);
    };

    const handleWindowBlur = () => {
      if (isUnloadingRef.current || Date.now() - mountTs < 1500) return;
      if (!navigator.onLine || !serverReachableRef.current) return;

      cancelPendingTimerOnly();
      // Grace period filters out browser reload button clicks & momentary UI focus while catching separate windows
      pendingStrikeTimerRef.current = window.setTimeout(() => {
        pendingStrikeTimerRef.current = null;
        if (isUnloadingRef.current || !navigator.onLine) return;
        if (document.hidden) {
          commitStrike('Switched away from exam browser tab');
        } else if (!document.hasFocus()) {
          commitStrike('Opened or switched to another window');
        }
      }, 2200);
    };

    const handleWindowFocus = () => {
      if (!document.hidden) {
        cancelPendingTimerOnly();
      }
    };

    window.addEventListener('keydown', handleReloadKey, true);
    window.addEventListener('beforeunload', markUnloadingAndCancel);
    window.addEventListener('pagehide', markUnloadingAndCancel);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      markUnloadingAndCancel();
      window.removeEventListener('keydown', handleReloadKey, true);
      window.removeEventListener('beforeunload', markUnloadingAndCancel);
      window.removeEventListener('pagehide', markUnloadingAndCancel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [activeEval, evalLocked, evalStatus, isDisqualifiedSuspended, loadSessions, user.user_id]);

  // Strict Copy/Cut/Paste/ContextMenu Block inside Active Exam
  const blockClipboardAction = (e: React.SyntheticEvent, actionName: string) => {
    if (!activeEval || evalLocked) return;
    e.preventDefault();
    setClipboardBlockedMsg(`${actionName} is disabled during active lab exam.`);
    setTimeout(() => setClipboardBlockedMsg(null), 2500);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x'].includes(e.key.toLowerCase())) {
      if (!evalLocked) {
        e.preventDefault();
        setClipboardBlockedMsg('Copy / Cut / Paste shortcuts (Ctrl+C/V/X) are disabled during lab exam.');
        setTimeout(() => setClipboardBlockedMsg(null), 2500);
      }
      return;
    }
  };

  const handleRunCustomInput = async () => {
    if (!activeEval || !currentProblem || evalLocked) return;
    if (!activeCode.trim()) {
      setError('Write your solution before running custom test input.');
      return;
    }
    setError(null);
    setRunningCustom(true);
    setCustomRunOutput(null);
    try {
      const res = await api.runCustomInput(activeEval.session.lab_session_id, {
        problem_id: currentProblem.problem_id,
        source_code: activeCode,
        language: activeLang,
        custom_input: activeCustomStdin,
      });
      setCustomRunOutput(res);
    } catch (err: any) {
      setError(err.message || 'Failed to run custom test input.');
    } finally {
      setRunningCustom(false);
    }
  };

  const handleRunPublicCases = async () => {
    if (!activeEval || !currentProblem || evalLocked) return;
    if (!activeCode.trim()) {
      setError('Write your solution before running sample test cases.');
      return;
    }
    setError(null);
    setRunningSamples(true);
    setSampleRunOutput(null);
    try {
      const res = await api.runPublicSamples(activeEval.session.lab_session_id, {
        problem_id: currentProblem.problem_id,
        source_code: activeCode,
        language: activeLang,
      });
      setSampleRunOutput(res);
    } catch (err: any) {
      setError(err.message || 'Failed to run public sample cases.');
    } finally {
      setRunningSamples(false);
    }
  };

  const handleSubmitProblemCode = async () => {
    if (!activeEval || !currentProblem || evalLocked) return;
    if (!activeCode.trim()) {
      setError('Code cannot be empty before submitting.');
      return;
    }
    if (!navigator.onLine) {
      setError('You appear offline. Reconnect to Wi-Fi/LAN to submit (your drafted code is safely saved locally).');
      return;
    }

    setError(null);
    setSubmitting(true);
    setActiveJob(null);

    const sessionId = activeEval.session.lab_session_id;
    try {
      const resp = await api.submitJob({
        workload_type: 'code_eval',
        problem_id: currentProblem.problem_id,
        lab_session_id: sessionId,
        cpu_milli: activeEval.session.per_job_cpu_milli || 500,
        ram_mib: activeEval.session.per_job_ram_mib || 256,
        vram_mib: activeEval.session.per_job_vram_mib || 0,
        time_limit_s: Math.max(2, Math.ceil(currentProblem.time_limit_ms / 1000) + 2),
        source_code: activeCode,
        language: activeLang,
      });

      setLastSubmittedCode((prev) => ({ ...prev, [currentProblem.problem_id]: activeCode }));
      setBannerMsg(`Submitted Job #${resp.job_id} — grading in progress...`);

      // Poll job detail until terminal state (tolerant to transient network drops)
      let finished = false;
      for (let i = 0; i < 65 && !finished; i++) {
        await new Promise((r) => setTimeout(r, 700));
        try {
          const detail = await api.getJobDetail(resp.job_id);
          setActiveJob(detail);
          if (['completed', 'failed', 'cancelled', 'released'].includes(detail.state)) {
            finished = true;
            const latestAtt = detail.attempts[detail.attempts.length - 1];
            const verdict = latestAtt?.verdict || detail.state.toUpperCase();
            setActiveEval((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                problems: prev.problems.map((p) =>
                  p.problem_id === currentProblem.problem_id ? { ...p, latest_verdict: verdict } : p
                ),
              };
            });
            setBannerMsg(`Question graded: ${verdict}`);
          }
        } catch {
          // continue retrying smoothly across transient network drops
        }
      }
    } catch (err: any) {
      setError(err.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualFinish = async () => {
    if (!activeEval || evalLocked) return;
    if (!window.confirm('Finish and submit your exam now? You will not be able to edit code afterward.')) {
      return;
    }
    const sid = activeEval.session.lab_session_id;
    try {
      const fin = await api.finishEvaluation(sid, false);
      setEvalLocked(true);
      setEvalStatus(fin.status);
      try { sessionStorage.removeItem(`cro_active_eval_${user.user_id}`); } catch {}
      setBannerMsg(
        fin.session_ended
          ? 'Lab exam submitted! All students have finished — evaluation closed and resources released.'
          : 'Lab exam submitted successfully!'
      );
      loadSessions();
      openReportModal(sid, activeEval.session.title);
    } catch (err: any) {
      setError(err.message || 'Failed to finish evaluation.');
    }
  };

  const handleDownloadPdf = async (sessionId: number) => {
    setDownloadingPdfId(sessionId);
    try {
      await api.downloadStudentReportPdf(sessionId);
    } catch (err: any) {
      setError(err.message || 'Failed to download PDF report.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  // Check if student is currently disqualified in any live exam right now
  const activeSuspendedExam = useMemo(() => {
    return sessions.find(
      (s) => s.kind === 'exam' && s.status_label === 'ACTIVE' && s.student_eval?.status === 'disqualified'
    );
  }, [sessions]);

  // If the exam closes early (because all remaining students finished), automatically unlock suspended view
  useEffect(() => {
    if (!activeEval || !isDisqualifiedSuspended) return;
    const match = sessions.find((s) => s.lab_session_id === activeEval.session.lab_session_id);
    if (match && match.status_label === 'COMPLETED') {
      setActiveEval(null);
      setIsDisqualifiedSuspended(false);
    }
  }, [activeEval, isDisqualifiedSuspended, sessions]);

  // =========================================================================
  // SUSPENDED SCREEN (Disqualified while exam is still running)
  // =========================================================================
  if ((activeEval && isDisqualifiedSuspended) || activeSuspendedExam) {
    const blockedSess = activeEval?.session || activeSuspendedExam!;
    return (
      <div className="max-w-2xl mx-auto py-8 sm:py-12 px-3">
        <div className="glass-card p-6 sm:p-8 border border-rose-500/40 text-center space-y-5 shadow-2xl">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <span className="px-2.5 py-1 rounded-full text-[11px] font-mono font-bold uppercase bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              Disqualified — Access Suspended
            </span>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 mt-2">
              {blockedSess.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
              You exceeded the allowed tab-switch limit ({blockedSess.max_tab_switches || 3} strikes). Access to the Evaluations workspace, problems, and live leaderboard is locked until this exam ends.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-700 dark:text-slate-300">
            Evaluations &amp; your historical report will unlock automatically after:{' '}
            <strong className="text-slate-900 dark:text-white">{formatIst24(blockedSess.closes_at)}</strong>
          </div>
          <div className="flex justify-center gap-3">
            <button
              onClick={() => {
                setActiveEval(null);
                setIsDisqualifiedSuspended(false);
                loadSessions();
              }}
              className="tactile-btn tactile-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Check Exam Status
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // WORKSPACE MODE (Active Lab Exam)
  // =========================================================================
  if (activeEval) {
    const sess = activeEval.session;
    const dangerClock = remainingSeconds <= 120;
    const sampleCases = (currentProblem?.test_cases || []).filter((tc) => tc.is_sample);

    return (
      <div
        className="space-y-4 select-none"
        style={{ WebkitUserSelect: 'none', userSelect: 'none' }}
        onCopy={(e) => blockClipboardAction(e, 'Copying')}
        onCut={(e) => blockClipboardAction(e, 'Cutting')}
        onPaste={(e) => blockClipboardAction(e, 'Pasting')}
        onContextMenu={(e) => blockClipboardAction(e, 'Context menu')}
        onDrop={(e) => blockClipboardAction(e, 'Drag-and-drop')}
      >
        {/* Top Proctoring Control Bar */}
        <div className="glass-card p-3.5 sm:p-4 border border-slate-200 dark:border-white/10 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                LAB EXAM
              </span>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">{sess.title}</h2>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                Faculty: <strong className="text-slate-900 dark:text-slate-200">{sess.faculty_name || sess.faculty_id}</strong>
              </span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
              <span>Pool: {sess.cpu_milli}m / {sess.ram_mib} MiB{(sess.vram_mib ?? 0) > 0 ? ` / ${sess.vram_mib} MiB GPU` : ''}</span>
              <span>Per Job: {sess.per_job_cpu_milli}m / {sess.per_job_ram_mib} MiB{(sess.per_job_vram_mib ?? 0) > 0 ? ` / ${sess.per_job_vram_mib} MiB GPU` : ''}</span>
              <span>Tab Lock &amp; No Copy/Paste Active</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!isOnline && (
              <span className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5" /> Reconnecting...
              </span>
            )}

            {/* Tab Lock Counter */}
            <div
              className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold flex items-center gap-1.5 ${
                strikes >= maxStrikes
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : strikes > 0
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                  : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Tab Strikes: {strikes} / {maxStrikes}</span>
            </div>

            {/* Countdown Timer */}
            <div
              className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-mono font-bold flex items-center gap-1.5 ${
                evalLocked
                  ? 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-white/15 text-slate-900 dark:text-slate-100'
                  : dangerClock
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-700 dark:text-rose-300 animate-pulse'
                  : 'bg-sky-500/15 border-sky-500/30 text-sky-800 dark:text-sky-300'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>{evalLocked ? evalStatus.toUpperCase() : formatCountdown(remainingSeconds)}</span>
            </div>

            {!evalLocked && (
              <button
                onClick={handleManualFinish}
                className="tactile-btn px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Finish Exam
              </button>
            )}

            <button
              onClick={() => {
                try {
                  sessionStorage.removeItem(`cro_active_eval_${user.user_id}`);
                } catch {
                  // ignore
                }
                setActiveEval(null);
              }}
              className="tactile-btn tactile-btn-secondary px-3 py-2 rounded-xl text-xs font-semibold"
            >
              Back
            </button>
          </div>
        </div>

        {/* High-Contrast Notices */}
        {proctorWarning && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{proctorWarning}</span>
          </div>
        )}
        {clipboardBlockedMsg && (
          <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2 font-medium">
            <Lock className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{clipboardBlockedMsg}</span>
          </div>
        )}
        {bannerMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{bannerMsg}</span>
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Question Navigation Strip (Numbered 1..N, NOT DB IDs) */}
        <div className="flex flex-wrap items-center gap-2">
          {activeEval.problems.map((p, idx) => {
            const qNum = p.display_number || idx + 1;
            const isSel = currentProblem?.problem_id === p.problem_id;
            return (
              <button
                key={p.problem_id}
                onClick={() => {
                  setSelectedProblemId(p.problem_id);
                  setActiveJob(null);
                  setSampleRunOutput(null);
                  setCustomRunOutput(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-2 transition-all ${
                  isSel
                    ? 'bg-sky-600 text-white border-sky-500 shadow-md'
                    : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>Q{qNum}. {p.title}</span>
                {p.latest_verdict && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      p.latest_verdict.toUpperCase() === 'ACCEPTED'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {p.latest_verdict}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Main Problem + Coding Split */}
        {currentProblem ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Problem Statement & Sample Cases */}
            <div className="lg:col-span-5 glass-card p-4 sm:p-5 border border-slate-200 dark:border-white/10 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Question {currentProblem.display_number || (activeEval.problems.findIndex((x) => x.problem_id === currentProblem.problem_id) + 1)} — {currentProblem.title}
                  </h3>
                  <span className="text-[11px] font-mono text-sky-700 dark:text-sky-400 font-semibold">
                    {currentProblem.time_limit_ms}ms · {currentProblem.memory_limit_mib}MiB
                  </span>
                </div>
                <p className="mt-3 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {currentProblem.description}
                </p>
              </div>

              {/* Public Sample Test Cases (Shown During Evaluation) */}
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                  Public Sample Test Cases ({sampleCases.length})
                </h4>

                {sampleCases.length > 0 ? (
                  <div className="space-y-2.5">
                    {sampleCases.map((tc, i) => (
                      <div key={tc.case_no} className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
                        <div className="font-semibold text-sky-700 dark:text-sky-300">Sample Case #{i + 1}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Input</span>
                            <pre className="mt-0.5 p-2 rounded bg-white dark:bg-black/50 border border-slate-200 dark:border-white/5 font-mono text-slate-900 dark:text-slate-200 whitespace-pre-wrap">
                              {tc.sample_input ?? '<empty>'}
                            </pre>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Expected Output</span>
                            <pre className="mt-0.5 p-2 rounded bg-white dark:bg-black/50 border border-slate-200 dark:border-white/5 font-mono text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap">
                              {tc.sample_output ?? '<empty>'}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No public sample cases defined for this question.</p>
                )}

                {currentProblem.private_cases_locked && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      Hidden test cases are evaluated on submission and unlock automatically after this exam finishes.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Code Editor + Run Public Samples + Verdict */}
            <div className="lg:col-span-7 glass-card p-4 sm:p-5 border border-slate-200 dark:border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Language:</label>
                  <select
                    value={activeLang}
                    disabled={evalLocked}
                    onChange={(e) => updateLang(e.target.value)}
                    className="glass-input text-xs py-1.5 px-2.5"
                  >
                    <option value="python">Python 3</option>
                    <option value="cpp">C++ (G++ 15)</option>
                    <option value="c">C (GCC 15)</option>
                    <option value="java">Java 25</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleRunPublicCases}
                    disabled={runningSamples || submitting || evalLocked}
                    className="tactile-btn tactile-btn-secondary flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Play className={`w-3.5 h-3.5 text-emerald-500 ${runningSamples ? 'animate-spin' : ''}`} />
                    {runningSamples ? 'Running Samples...' : 'Run Public Cases'}
                  </button>

                  <button
                    type="button"
                    onClick={handleSubmitProblemCode}
                    disabled={submitting || evalLocked}
                    className="tactile-btn tactile-btn-primary flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-sky-500/20"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {submitting ? 'Submitting...' : 'Submit Code'}
                  </button>
                </div>
              </div>

              <CodeEditor
                value={activeCode}
                disabled={evalLocked}
                onChange={updateCode}
                language={activeLang}
                rows={15}
                onKeyDown={handleEditorKeyDown}
                onCopy={(e) => blockClipboardAction(e, 'Copying')}
                onCut={(e) => blockClipboardAction(e, 'Cutting')}
                onPaste={(e) => blockClipboardAction(e, 'Pasting')}
                onDrop={(e) => blockClipboardAction(e, 'Drag-and-drop')}
                placeholder="Type your solution directly here (auto-brackets enabled, copy/paste disabled)..."
              />

              {/* Custom Input Test Runner (stdin) */}
              <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 font-mono">
                    <Terminal className="w-3.5 h-3.5 text-sky-500" />
                    <span>Custom Test Case Input (stdin)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleRunCustomInput}
                    disabled={runningCustom || submitting || evalLocked}
                    className="tactile-btn tactile-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Play className={`w-3 h-3 text-sky-500 ${runningCustom ? 'animate-spin' : ''}`} />
                    {runningCustom ? 'Running...' : 'Run Custom Input'}
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={activeCustomStdin}
                  disabled={evalLocked}
                  onChange={(e) => updateCustomStdin(e.target.value)}
                  onCopy={(e) => blockClipboardAction(e, 'Copying')}
                  onCut={(e) => blockClipboardAction(e, 'Cutting')}
                  onPaste={(e) => blockClipboardAction(e, 'Pasting')}
                  spellCheck={false}
                  className="glass-input w-full text-xs font-mono select-text"
                  style={{ WebkitUserSelect: 'text', userSelect: 'text' }}
                  placeholder="Enter custom test case input (stdin) to test your code..."
                />

                {customRunOutput && (
                  <div className="p-3 rounded-lg bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-xs font-mono space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 dark:text-slate-200">Custom Execution Output</span>
                      <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                        !customRunOutput.compile_ok || customRunOutput.end_reason !== 'completed'
                          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                          : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      }`}>
                        {!customRunOutput.compile_ok
                          ? 'Compile Error'
                          : customRunOutput.end_reason === 'timeout'
                          ? `TLE (${customRunOutput.time_ms}ms)`
                          : customRunOutput.end_reason === 'runtime_error'
                          ? `Runtime Error (${customRunOutput.time_ms}ms)`
                          : `Executed (${customRunOutput.time_ms}ms)`}
                      </span>
                    </div>
                    {!customRunOutput.compile_ok ? (
                      <pre className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-200 whitespace-pre-wrap text-[11px] overflow-x-auto">
                        {customRunOutput.compile_log}
                      </pre>
                    ) : (
                      <>
                        <div>
                          <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 font-semibold block">stdout</span>
                          <pre className="p-2 rounded bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-white/10 text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap text-[11px] max-h-36 overflow-y-auto">
                            {customRunOutput.stdout || '<empty>'}
                          </pre>
                        </div>
                        {customRunOutput.stderr && (
                          <div>
                            <span className="text-[10px] uppercase text-rose-500 font-semibold block">stderr</span>
                            <pre className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 whitespace-pre-wrap text-[11px] max-h-28 overflow-y-auto">
                              {customRunOutput.stderr}
                            </pre>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Public Sample Test Execution Output */}
              {sampleRunOutput && (
                <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-white/10 space-y-2.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-sky-500" />
                    Public Sample Test Output
                  </div>
                  {!sampleRunOutput.compile_ok ? (
                    <pre className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] font-mono text-rose-800 dark:text-rose-200 whitespace-pre-wrap overflow-x-auto">
                      {sampleRunOutput.compile_log}
                    </pre>
                  ) : (
                    <div className="space-y-2">
                      {(sampleRunOutput.results || []).map((r: any, idx: number) => (
                        <div key={r.case_no} className="p-2.5 rounded-lg bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-[11px] font-mono space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-800 dark:text-slate-200">Sample #{idx + 1}</span>
                            <span className={`px-2 py-0.5 rounded font-bold ${r.passed ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'}`}>
                              {r.verdict} ({r.time_ms}ms)
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">Your Output: </span>
                            <span className="text-slate-900 dark:text-slate-100 whitespace-pre-wrap">{r.actual_output || '<empty>'}</span>
                          </div>
                          {!r.passed && (
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Expected: </span>
                              <span className="text-emerald-700 dark:text-emerald-300 whitespace-pre-wrap">{r.expected_output || '<empty>'}</span>
                            </div>
                          )}
                          {r.stderr && (
                            <pre className="text-rose-700 dark:text-rose-300 whitespace-pre-wrap">{r.stderr}</pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Final Submission Verdict Box (Hides private cases breakdown while active) */}
              {activeJob && (
                <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs flex-wrap gap-2">
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      Submission #{activeJob.job_id} — State:{' '}
                      <strong className="uppercase text-sky-700 dark:text-sky-300">{activeJob.state}</strong>
                    </span>
                    {activeJob.attempts.length > 0 && (
                      <span
                        className={`px-2.5 py-0.5 rounded font-bold text-[11px] ${
                          (activeJob.attempts[activeJob.attempts.length - 1].verdict || '').toUpperCase() === 'ACCEPTED'
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        Verdict: {activeJob.attempts[activeJob.attempts.length - 1].verdict || 'RUNNING'}
                      </span>
                    )}
                  </div>

                  {activeJob.state === 'queued' && (
                    <div className="text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Session pool busy — queued and will auto-run as soon as capacity frees...
                    </div>
                  )}

                  {activeJob.attempts.length > 0 && activeJob.attempts[activeJob.attempts.length - 1].stderr && (
                    <pre className="p-2.5 rounded bg-white dark:bg-black/50 border border-rose-500/20 text-[11px] font-mono text-rose-700 dark:text-rose-300 max-h-28 overflow-auto whitespace-pre-wrap">
                      {activeJob.attempts[activeJob.attempts.length - 1].stderr}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="glass-card p-8 text-center text-sm text-slate-600 dark:text-slate-400">
            No problems are assigned to this exam yet. Contact your faculty advisor.
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // EVALUATIONS DASHBOARD LIST (Exam Evaluations + Student History Modals)
  // =========================================================================
  const activeAndUpcoming = sessions.filter((s) => s.status_label !== 'COMPLETED');
  const completedHistory = sessions.filter((s) => s.status_label === 'COMPLETED');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-card p-4 sm:p-5 border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-emerald-500 shrink-0" />
            Lab Exam Evaluations
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Proctored lab exams from your mapped faculty advisors. Normal practice lab sessions run inside Code Arena.
          </p>
        </div>

        <button
          onClick={loadSessions}
          className="tactile-btn tactile-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 w-full sm:w-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          Refresh Evaluations
        </button>
      </div>

      {bannerMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{bannerMsg}</span>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Active & Upcoming Exams */}
      <div className="space-y-3">
        <h2 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
          <Play className="w-4 h-4 text-sky-500" />
          Available &amp; Upcoming Exams ({activeAndUpcoming.length})
        </h2>

        {activeAndUpcoming.length === 0 ? (
          <div className="glass-card p-6 sm:p-8 border border-slate-200 dark:border-white/10 text-center text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            No active or upcoming lab exams scheduled for you right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeAndUpcoming.map((s) => {
              const evalState = s.student_eval;
              const isLockedDone = evalState && ['submitted', 'auto_submitted', 'disqualified'].includes(evalState.status);
              return (
                <div key={s.lab_session_id} className="glass-card p-4 sm:p-5 border border-slate-200 dark:border-white/10 space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            s.status_label === 'ACTIVE'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {s.status_label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">LAB EXAM</span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1.5">{s.title}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        Faculty: {s.faculty_name || s.faculty_id}
                      </p>
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-600 dark:text-slate-400">
                      <div>{s.assigned_problems?.length || 0} Questions</div>
                      <div>Max Strikes: {s.max_tab_switches || 3}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-white/10 text-[11px] font-mono">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Opens</span>
                      <span className="text-slate-900 dark:text-slate-200">{formatIst24(s.opens_at)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Closes (Auto-Submit)</span>
                      <span className="text-slate-900 dark:text-slate-200">{formatIst24(s.closes_at)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 flex-wrap gap-2">
                    <span className="flex items-center gap-1.5 font-mono">
                      <Cpu className="w-3.5 h-3.5 text-sky-500" />
                      Pool: {s.cpu_milli}m / {s.ram_mib} MiB{(s.vram_mib ?? 0) > 0 ? ` / ${s.vram_mib} MiB GPU` : ''} ({s.per_job_ram_mib} MiB/job{(s.per_job_vram_mib ?? 0) > 0 ? `, ${s.per_job_vram_mib} MiB GPU/job` : ''})
                    </span>
                    {evalState && (
                      <span className="text-amber-700 dark:text-amber-300 font-mono font-semibold">
                        Strikes: {evalState.tab_switch_strikes}/{s.max_tab_switches || 3}
                      </span>
                    )}
                  </div>

                  <div className="pt-1">
                    {s.status_label === 'ACTIVE' && (
                      <button
                        onClick={() => handleOpenEvaluation(s.lab_session_id)}
                        className={`tactile-btn w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 ${
                          isLockedDone
                            ? 'tactile-btn-secondary'
                            : 'tactile-btn-primary bg-emerald-600 hover:bg-emerald-500'
                        }`}
                      >
                        {isLockedDone ? (
                          <>
                            <Lock className="w-4 h-4" />
                            Submitted ({evalState?.status})
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4" />
                            {evalState ? 'Resume Evaluation' : 'Start Evaluation'}
                          </>
                        )}
                      </button>
                    )}
                    {s.status_label === 'UPCOMING' && (
                      <div className="w-full py-2 text-center rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-400">
                        Opens at {formatIst24(s.opens_at)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Exam Evaluation History (2 clean modal buttons: Leaderboard & Student Complexity Report) */}
      <div className="space-y-3">
        <h2 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
          <Award className="w-4 h-4 text-purple-500" />
          Evaluation History ({completedHistory.length})
        </h2>

        {completedHistory.length === 0 ? (
          <div className="glass-card p-6 border border-slate-200 dark:border-white/10 text-center text-xs text-slate-600 dark:text-slate-400">
            Completed exams will appear here with your personal Complexity Report &amp; Session Leaderboard.
          </div>
        ) : (
          <div className="space-y-3">
            {completedHistory.map((s) => (
              <div
                key={s.lab_session_id}
                className="glass-card p-4 border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      COMPLETED
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{s.title}</span>
                    {s.allow_public_cases_after_end && (
                      <span className="text-[10px] text-sky-700 dark:text-sky-300 flex items-center gap-1">
                        <Unlock className="w-3 h-3" /> Private Cases Unlocked
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono flex flex-wrap gap-x-4 gap-y-1">
                    <span>Ended: {formatIst24(s.closes_at)}</span>
                    <span>Faculty: {s.faculty_name || s.faculty_id}</span>
                    {s.student_eval && (
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        My Score: {s.student_eval.total_score}% | Strikes: {s.student_eval.tab_switch_strikes}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => openLeaderboardModal(s.lab_session_id, s.title)}
                    className="tactile-btn tactile-btn-secondary flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Trophy className="w-3.5 h-3.5 text-amber-500" />
                    Leaderboard
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportModal(s.lab_session_id, s.title)}
                    className="tactile-btn tactile-btn-primary flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Award className="w-3.5 h-3.5" />
                    Complexity Report
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* MODAL POPUPS FOR LEADERBOARD & STUDENT COMPLEXITY REPORT */}
      {/* =================================================================== */}
      {modalKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm">
          <div className="glass-card w-full max-w-4xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 border border-slate-200 dark:border-white/15 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10 gap-2">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base flex items-center gap-2 truncate">
                  {modalKind === 'leaderboard' ? (
                    <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
                  ) : (
                    <Award className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                  <span className="truncate">
                    {modalKind === 'leaderboard' ? `Leaderboard — ${modalSessionTitle}` : `My Complexity & Performance Report — ${modalSessionTitle}`}
                  </span>
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {modalKind === 'report' && modalSessionId && !modalLoading && (
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(modalSessionId)}
                    disabled={downloadingPdfId === modalSessionId}
                    className="tactile-btn tactile-btn-primary px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{downloadingPdfId === modalSessionId ? 'Preparing PDF...' : 'Download My PDF'}</span>
                    <span className="sm:hidden">PDF</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setModalKind(null);
                    setStudentReport(null);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {modalLoading ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                <RefreshCw className="w-5 h-5 animate-spin text-sky-500" />
                <span>Loading {modalKind === 'leaderboard' ? 'session leaderboard' : 'student performance & complexity analysis'}...</span>
              </div>
            ) : modalKind === 'leaderboard' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 uppercase text-[11px]">
                      <th className="py-2.5 px-3">Rank</th>
                      <th className="py-2.5 px-3">USN / ID</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Solved</th>
                      <th className="py-2.5 px-3">Score</th>
                      <th className="py-2.5 px-3">Submitted Time</th>
                      <th className="py-2.5 px-3">Runtime</th>
                      <th className="py-2.5 px-3">Tries</th>
                      <th className="py-2.5 px-3">Strikes</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                    {leaderboard.map((row) => (
                      <tr
                        key={row.student_id}
                        className={row.student_id === user.user_id ? 'bg-sky-500/15 font-semibold' : ''}
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-amber-700 dark:text-amber-300">#{row.rank}</td>
                        <td className="py-2.5 px-3 font-mono">{row.student_id}</td>
                        <td className="py-2.5 px-3">{row.student_name}</td>
                        <td className="py-2.5 px-3 font-mono text-emerald-700 dark:text-emerald-300">
                          {row.problems_solved}/{row.total_problems}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold">{row.total_score.toFixed(1)}%</td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          <div>{row.problem_submit_ist || row.submitted_at_ist}</div>
                          {row.cumulative_time_label && row.cumulative_time_label !== '-' && (
                            <span className="text-[10px] text-sky-700 dark:text-sky-300">+{row.cumulative_time_label}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono">{row.avg_time_ms} ms</td>
                        <td className="py-2.5 px-3 font-mono">{row.total_attempts ?? '-'}</td>
                        <td className="py-2.5 px-3 font-mono">{row.tab_switch_strikes}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded text-[10px] uppercase font-bold bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {leaderboard.length === 0 && (
                      <tr>
                        <td colSpan={10} className="py-6 text-center text-slate-500 dark:text-slate-400">
                          No submissions recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : studentReport ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400">My Rank &amp; Score</span>
                    <div className="text-base font-bold text-sky-700 dark:text-sky-300 font-mono">
                      #{studentReport.summary?.rank} · {Number(studentReport.summary?.total_score || 0).toFixed(1)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Solved Questions</span>
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                      {studentReport.summary?.problems_solved}/{studentReport.summary?.total_problems}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400">Runtime / Peak Mem</span>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">
                      {studentReport.summary?.avg_time_ms}ms · {studentReport.summary?.peak_memory_kib}KiB
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10">
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400">My Complexity</span>
                    <div className="text-sm font-bold text-indigo-700 dark:text-purple-300 font-mono">
                      {studentReport.summary?.dominant_time_complexity} / {studentReport.summary?.dominant_space_complexity}
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {(studentReport.problems || []).map((p: any, idx: number) => (
                    <div key={p.problem_id} className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-white/10 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            Q{idx + 1}. {p.title}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              (p.verdict || '').toUpperCase() === 'ACCEPTED'
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {p.verdict}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-slate-700 dark:text-slate-300 flex flex-wrap gap-3">
                          <span>Cases: {p.passed_cases}/{p.total_cases}</span>
                          <span>Time: {p.exec_time_ms}ms</span>
                          <span>Mem: {p.peak_memory_kib}KiB</span>
                          <span className="text-indigo-700 dark:text-purple-300 font-bold">Time: {p.time_complexity}</span>
                          <span className="text-sky-700 dark:text-cyan-300 font-bold">Space: {p.space_complexity}</span>
                        </div>
                      </div>

                      {Array.isArray(p.observations) && p.observations.length > 0 && (
                        <ul className="text-xs text-slate-600 dark:text-slate-400 list-disc pl-5 space-y-0.5">
                          {p.observations.map((obs: string, i: number) => (
                            <li key={i}>{obs}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
