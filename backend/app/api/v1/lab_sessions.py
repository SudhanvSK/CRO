"""
Lab Sessions, Proctored Evaluations, Tab-Lock, Leaderboard, History & PDF Reports Router (E2/E4)
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_current_user_optional, get_db, require_role
from app.api.v1.problems import check_private_cases_lock
from app.engines.e1_execution.analyzer import analyze_code_complexity
from app.engines.e1_execution.evaluator import code_evaluator
from app.engines.e4_monitoring.pdf_report import (
    build_faculty_report_pdf,
    build_student_report_pdf,
)
from app.engines.e4_monitoring.schemas import SessionUser, UserRole
from app.models.execution import Attempt, Problem, TestCase, TestResult
from app.models.jobs import (
    Job,
    LabSession,
    LabSessionProblem,
    LabSessionStudent,
    StudentEvaluation,
)
from app.models.users import User, FacultyStudent

router = APIRouter(prefix="/lab-sessions", tags=["Lab Sessions"])

# Limit concurrent sample/custom runner compilations so 35 simultaneous clicks never saturate host CPU/RAM
_SANDBOX_TEST_SEMAPHORE = threading.Semaphore(6)

IST_OFFSET = timedelta(hours=5, minutes=30)


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_naive_utc(dt: datetime) -> datetime:
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _fmt_ist(dt: Optional[datetime]) -> str:
    if dt is None:
        return "-"
    utc_dt = _ensure_utc(dt)
    ist_dt = utc_dt + IST_OFFSET  # type: ignore[operator]
    return ist_dt.strftime("%d %b %Y, %H:%M:%S")


def _detect_lang_from_path(path: Optional[str]) -> str:
    if not path:
        return "python"
    ext = os.path.splitext(path)[1].lower()
    if ext in (".cpp", ".cc", ".cxx"):
        return "cpp"
    if ext == ".c":
        return "c"
    if ext == ".java":
        return "java"
    return "python"


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------

class AssignedProblemBrief(BaseModel):
    problem_id: int
    title: str
    time_limit_ms: int
    memory_limit_mib: int
    problem_order: int = 1
    max_score: int = 100


class StudentEvalBrief(BaseModel):
    eval_id: int
    status: str
    started_at: datetime
    submitted_at: Optional[datetime] = None
    tab_switch_strikes: int = 0
    total_score: int = 0
    problems_solved: int = 0


class CreateLabSessionRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=128)
    kind: str = Field(..., description="'exam' or 'lab'")
    opens_at: datetime
    closes_at: datetime
    cpu_milli: int = Field(default=2000, ge=250, le=64000)
    ram_mib: int = Field(default=2048, ge=128, le=65536)
    vram_mib: int = Field(default=0, ge=0, le=65536)
    per_job_cpu_milli: int = Field(default=500, ge=100, le=16000)
    per_job_ram_mib: int = Field(default=256, ge=64, le=16384)
    per_job_vram_mib: int = Field(default=0, ge=0, le=65536)
    max_tab_switches: int = Field(default=3, ge=1, le=20)
    target_scope: str = Field(default="all_mapped", description="'all_mapped' or 'selected'")
    allow_public_cases_after_end: bool = True
    description: Optional[str] = None
    problem_ids: List[int] = Field(default_factory=list)
    student_ids: List[str] = Field(default_factory=list)


class UpdateLabSessionRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=2, max_length=128)
    kind: Optional[str] = None
    opens_at: Optional[datetime] = None
    closes_at: Optional[datetime] = None
    cpu_milli: Optional[int] = Field(None, ge=250, le=64000)
    ram_mib: Optional[int] = Field(None, ge=128, le=65536)
    vram_mib: Optional[int] = Field(None, ge=0, le=65536)
    per_job_cpu_milli: Optional[int] = Field(None, ge=100, le=16000)
    per_job_ram_mib: Optional[int] = Field(None, ge=64, le=16384)
    per_job_vram_mib: Optional[int] = Field(None, ge=0, le=65536)
    max_tab_switches: Optional[int] = Field(None, ge=1, le=20)
    target_scope: Optional[str] = None
    allow_public_cases_after_end: Optional[bool] = None
    description: Optional[str] = None
    problem_ids: Optional[List[int]] = None
    student_ids: Optional[List[str]] = None


class LabSessionItem(BaseModel):
    lab_session_id: int
    faculty_id: str
    faculty_name: Optional[str] = None
    title: str
    kind: str
    opens_at: datetime
    closes_at: datetime
    is_active: bool
    status_label: str = "UPCOMING"
    cpu_milli: int = 2000
    ram_mib: int = 2048
    vram_mib: int = 0
    per_job_cpu_milli: int = 500
    per_job_ram_mib: int = 256
    per_job_vram_mib: int = 0
    max_tab_switches: int = 3
    target_scope: str = "all_mapped"
    allow_public_cases_after_end: bool = True
    description: Optional[str] = None
    problem_ids: List[int] = []
    assigned_problems: List[AssignedProblemBrief] = []
    student_ids: List[str] = []
    participant_count: int = 0
    submission_count: int = 0
    server_now: Optional[datetime] = None
    student_eval: Optional[StudentEvalBrief] = None


class TabStrikeRequest(BaseModel):
    reason: Optional[str] = "Browser tab switched or window lost focus"


class FinishEvaluationRequest(BaseModel):
    auto_submitted: bool = False


class RunSampleRequest(BaseModel):
    problem_id: int
    source_code: str = Field(..., min_length=1)
    language: str = Field("python", description="'python', 'c', 'cpp', or 'java'")


class RunCustomRequest(BaseModel):
    problem_id: Optional[int] = None
    source_code: str = Field(..., min_length=1)
    language: str = Field("python", description="'python', 'c', 'cpp', or 'java'")
    custom_input: str = Field("", description="Custom stdin input for testing")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _is_student_eligible(db: Session, sess: LabSession, student_user: Optional[User]) -> bool:
    if not student_user:
        return False
    invited = (
        db.query(LabSessionStudent)
        .filter(
            LabSessionStudent.lab_session_id == sess.lab_session_id,
            LabSessionStudent.student_id == student_user.user_id,
        )
        .first()
    )
    if sess.target_scope == "selected":
        return invited is not None
    mapped_link = (
        db.query(FacultyStudent)
        .filter(
            FacultyStudent.faculty_id == sess.faculty_id,
            FacultyStudent.student_id == student_user.user_id,
        )
        .first()
    )
    return (student_user.faculty_id == sess.faculty_id) or (mapped_link is not None) or (invited is not None)


def _get_eligible_student_ids(db: Session, sess: LabSession) -> Set[str]:
    """
    Returns exact set of valid student user_ids eligible for this session:
    - 'selected': students listed in LabSessionStudent
    - 'all_mapped': students mapped via User.faculty_id, FacultyStudent, or LabSessionStudent
    """
    if sess.target_scope == "selected":
        invited_ids = {
            r.student_id
            for r in db.query(LabSessionStudent.student_id)
            .filter(LabSessionStudent.lab_session_id == sess.lab_session_id)
            .all()
        }
        if not invited_ids:
            return set()
        return {
            u.user_id
            for u in db.query(User.user_id)
            .filter(User.role == "student", User.user_id.in_(invited_ids))
            .all()
        }

    legacy_ids = {
        u.user_id
        for u in db.query(User.user_id)
        .filter(User.role == "student", User.faculty_id == sess.faculty_id)
        .all()
    }
    mapped_ids = {
        fs.student_id
        for fs in db.query(FacultyStudent.student_id)
        .filter(FacultyStudent.faculty_id == sess.faculty_id)
        .all()
    }
    invited_ids = {
        r.student_id
        for r in db.query(LabSessionStudent.student_id)
        .filter(LabSessionStudent.lab_session_id == sess.lab_session_id)
        .all()
    }
    candidate_ids = legacy_ids | mapped_ids | invited_ids
    if not candidate_ids:
        return set()
    return {
        u.user_id
        for u in db.query(User.user_id)
        .filter(User.role == "student", User.user_id.in_(candidate_ids))
        .all()
    }


def _auto_close_session_if_all_finished(db: Session, sess: LabSession) -> bool:
    """
    Ends a Lab Evaluation ('exam') early and releases its reserved cluster resources
    once every eligible mapped/selected student has finished ('submitted',
    'auto_submitted', or 'disqualified').
    """
    if sess.kind != "exam":
        return False

    # Production SessionLocalSync uses autoflush=False; flush pending StudentEvaluation
    # or roster edits before querying completion status from the database.
    db.flush()

    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    opens_naive = _to_naive_utc(sess.opens_at)
    closes_naive = _to_naive_utc(sess.closes_at)
    if not (opens_naive <= now_naive <= closes_naive):
        return False

    eligible_ids = _get_eligible_student_ids(db, sess)
    if not eligible_ids:
        return False

    eval_rows = (
        db.query(StudentEvaluation.student_id, StudentEvaluation.status)
        .filter(
            StudentEvaluation.lab_session_id == sess.lab_session_id,
            StudentEvaluation.student_id.in_(eligible_ids),
        )
        .all()
    )
    status_by_sid = {row.student_id: row.status for row in eval_rows}
    final_states = ("submitted", "auto_submitted", "disqualified")
    if not all(status_by_sid.get(sid) in final_states for sid in eligible_ids):
        return False

    candidate_close = now_naive - timedelta(milliseconds=10)
    if candidate_close <= opens_naive:
        sess.opens_at = now_naive - timedelta(seconds=1)
        candidate_close = now_naive - timedelta(milliseconds=10)

    sess.closes_at = min(closes_naive, candidate_close)
    return True


def _notify_session_resources_released() -> None:
    try:
        from app.core.orchestrator import system_orchestrator
        system_orchestrator.e3._notify_capacity_changed()
        system_orchestrator._admission_event.set()
    except Exception:
        pass


def reconcile_completed_exam_sessions(db: Session) -> int:
    """Closes any active exam sessions where every eligible student has already ended their eval."""
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    exams = db.query(LabSession).filter(LabSession.kind == "exam").all()
    closed_count = 0
    for s in exams:
        opens_naive = _to_naive_utc(s.opens_at)
        closes_naive = _to_naive_utc(s.closes_at)
        if opens_naive <= now_naive <= closes_naive and _auto_close_session_if_all_finished(db, s):
            closed_count += 1
    if closed_count > 0:
        db.commit()
        _notify_session_resources_released()
    return closed_count


def _get_session_problem_rows(db: Session, session_id: int) -> List[tuple]:
    rows = (
        db.query(LabSessionProblem, Problem)
        .join(Problem, Problem.problem_id == LabSessionProblem.problem_id)
        .filter(LabSessionProblem.lab_session_id == session_id)
        .order_by(LabSessionProblem.problem_order.asc(), Problem.problem_id.asc())
        .all()
    )
    return rows


def _build_session_item(
    db: Session,
    sess: LabSession,
    current_user: Optional[SessionUser] = None,
    faculty_names: Optional[Dict[str, str]] = None,
) -> LabSessionItem:
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    opens_naive = _to_naive_utc(sess.opens_at)
    closes_naive = _to_naive_utc(sess.closes_at)
    is_active = opens_naive <= now_naive <= closes_naive
    if now_naive < opens_naive:
        status_label = "UPCOMING"
    elif is_active:
        status_label = "ACTIVE"
    else:
        status_label = "COMPLETED"

    prob_rows = _get_session_problem_rows(db, sess.lab_session_id)
    assigned_problems = [
        AssignedProblemBrief(
            problem_id=p.problem_id,
            title=p.title,
            time_limit_ms=p.time_limit_ms,
            memory_limit_mib=p.memory_limit_mib,
            problem_order=lsp.problem_order,
            max_score=lsp.max_score,
        )
        for lsp, p in prob_rows
    ]
    problem_ids = [ap.problem_id for ap in assigned_problems]

    student_ids = [
        r.student_id
        for r in db.query(LabSessionStudent)
        .filter(LabSessionStudent.lab_session_id == sess.lab_session_id)
        .all()
    ]

    fac_name = faculty_names.get(sess.faculty_id) if faculty_names else None
    if fac_name is None:
        fac_obj = db.query(User).filter(User.user_id == sess.faculty_id).first()
        fac_name = fac_obj.full_name if fac_obj else sess.faculty_id

    participant_count = (
        db.query(StudentEvaluation)
        .filter(StudentEvaluation.lab_session_id == sess.lab_session_id)
        .count()
    )
    submission_count = (
        db.query(Job)
        .filter(Job.lab_session_id == sess.lab_session_id)
        .count()
    )

    st_eval_brief: Optional[StudentEvalBrief] = None
    if current_user and str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role) == "student":
        se = (
            db.query(StudentEvaluation)
            .filter(
                StudentEvaluation.lab_session_id == sess.lab_session_id,
                StudentEvaluation.student_id == current_user.user_id,
            )
            .first()
        )
        if se:
            st_eval_brief = StudentEvalBrief(
                eval_id=se.eval_id,
                status=se.status,
                started_at=_ensure_utc(se.started_at),  # type: ignore[arg-type]
                submitted_at=_ensure_utc(se.submitted_at),
                tab_switch_strikes=se.tab_switch_strikes,
                total_score=se.total_score,
                problems_solved=se.problems_solved,
            )

    return LabSessionItem(
        lab_session_id=sess.lab_session_id,
        faculty_id=sess.faculty_id,
        faculty_name=fac_name,
        title=sess.title,
        kind=sess.kind,
        opens_at=_ensure_utc(sess.opens_at),  # type: ignore[arg-type]
        closes_at=_ensure_utc(sess.closes_at),  # type: ignore[arg-type]
        is_active=is_active,
        status_label=status_label,
        cpu_milli=sess.cpu_milli,
        ram_mib=sess.ram_mib,
        vram_mib=getattr(sess, "vram_mib", 0) or 0,
        per_job_cpu_milli=getattr(sess, "per_job_cpu_milli", 500) or 500,
        per_job_ram_mib=getattr(sess, "per_job_ram_mib", 256) or 256,
        per_job_vram_mib=getattr(sess, "per_job_vram_mib", 0) or 0,
        max_tab_switches=getattr(sess, "max_tab_switches", 3) or 3,
        target_scope=getattr(sess, "target_scope", "all_mapped") or "all_mapped",
        allow_public_cases_after_end=bool(getattr(sess, "allow_public_cases_after_end", True)),
        description=getattr(sess, "description", None),
        problem_ids=problem_ids,
        assigned_problems=assigned_problems,
        student_ids=student_ids,
        participant_count=participant_count,
        submission_count=submission_count,
        server_now=datetime.now(timezone.utc),
        student_eval=st_eval_brief,
    )


def _compute_student_problem_outcomes(
    db: Session,
    sess: LabSession,
    student_id: str,
    problem_defs: List[Dict[str, Any]],
) -> tuple[int, float, int, int, List[Dict[str, Any]]]:
    """
    Aggregate a single student's best/latest submission across every problem in a session.
    Returns (problems_solved, avg_score_pct, avg_time_ms, peak_memory_kib, detailed_problems).
    """
    jobs = (
        db.query(Job)
        .filter(
            Job.lab_session_id == sess.lab_session_id,
            Job.user_id == student_id,
            Job.problem_id.isnot(None),
        )
        .order_by(Job.submitted_at.desc(), Job.job_id.desc())
        .all()
    )

    jobs_by_prob: Dict[int, List[Job]] = {}
    for j in jobs:
        if j.problem_id is not None:
            jobs_by_prob.setdefault(j.problem_id, []).append(j)

    detailed_problems: List[Dict[str, Any]] = []
    solved_count = 0
    total_pct_sum = 0.0
    runtime_samples: List[int] = []
    peak_mem_overall = 0

    for pdef in problem_defs:
        pid = pdef["problem_id"]
        p_jobs = jobs_by_prob.get(pid, [])
        total_cases = (
            db.query(TestCase).filter(TestCase.problem_id == pid).count()
        )

        best_job: Optional[Job] = None
        best_attempt: Optional[Attempt] = None
        best_results: List[TestResult] = []
        best_passed = -1
        best_is_ac = False

        for candidate_job in p_jobs:
            att = (
                db.query(Attempt)
                .filter(Attempt.job_id == candidate_job.job_id)
                .order_by(Attempt.attempt_no.desc())
                .first()
            )
            if not att:
                if best_job is None:
                    best_job = candidate_job
                continue

            results = (
                db.query(TestResult)
                .filter(TestResult.attempt_id == att.attempt_id)
                .order_by(TestResult.case_no.asc())
                .all()
            )
            passed_cnt = sum(1 for r in results if (r.verdict or "").upper() == "ACCEPTED")
            is_ac = ((att.verdict or "").upper() == "ACCEPTED")

            if (
                best_job is None
                or (is_ac and not best_is_ac)
                or (is_ac == best_is_ac and passed_cnt > best_passed)
                or (
                    is_ac == best_is_ac
                    and passed_cnt == best_passed
                    and candidate_job.submitted_at < best_job.submitted_at
                )
            ):
                best_job = candidate_job
                best_attempt = att
                best_results = results
                best_passed = passed_cnt
                best_is_ac = is_ac

        if best_job is None:
            detailed_problems.append({
                "problem_id": pid,
                "title": pdef["title"],
                "language": "-",
                "verdict": "NOT_ATTEMPTED",
                "passed_cases": 0,
                "total_cases": total_cases,
                "score_pct": 0.0,
                "exec_time_ms": 0,
                "peak_memory_kib": 0,
                "attempts_count": 0,
                "submitted_at": None,
                "elapsed_s": 0,
                "submitted_at_ist": "-",
                "time_complexity": "N/A",
                "space_complexity": "N/A",
                "loop_depth": 0,
                "uses_recursion": False,
                "lines_of_code": 0,
                "observations": ["No submission recorded for this problem."],
            })
            continue

        verdict = best_attempt.verdict if best_attempt and best_attempt.verdict else best_job.state.upper()
        passed_final = max(0, best_passed) if best_attempt else 0
        eff_total = max(total_cases, len(best_results))

        if (verdict or "").upper() == "ACCEPTED":
            solved_count += 1
            score_pct = 100.0
        elif eff_total > 0 and passed_final > 0:
            score_pct = round((passed_final / eff_total) * 100.0, 1)
        else:
            score_pct = 0.0

        total_pct_sum += score_pct
        exec_ms = sum(r.time_ms or 0 for r in best_results)
        peak_kib = max((r.memory_kib or 0 for r in best_results), default=0)
        if best_results:
            runtime_samples.append(exec_ms)
            peak_mem_overall = max(peak_mem_overall, peak_kib)

        lang = _detect_lang_from_path(best_job.payload_path)
        source_code = ""
        if best_job.payload_path and os.path.exists(best_job.payload_path):
            try:
                with open(best_job.payload_path, "r", encoding="utf-8", errors="replace") as f:
                    source_code = f.read(131072)
            except Exception:
                source_code = ""

        complexity = analyze_code_complexity(source_code, lang)

        sess_open_utc = _ensure_utc(sess.opens_at)
        best_sub_utc = _ensure_utc(best_job.submitted_at)
        elapsed_s = (
            int(max(0.0, (best_sub_utc - sess_open_utc).total_seconds()))
            if best_sub_utc and sess_open_utc
            else 0
        )

        detailed_problems.append({
            "problem_id": pid,
            "title": pdef["title"],
            "language": lang,
            "verdict": verdict,
            "passed_cases": passed_final,
            "total_cases": eff_total,
            "score_pct": score_pct,
            "exec_time_ms": exec_ms,
            "peak_memory_kib": peak_kib,
            "attempts_count": len(p_jobs),
            "submitted_at": best_sub_utc,
            "elapsed_s": elapsed_s,
            "submitted_at_ist": _fmt_ist(best_job.submitted_at),
            "time_complexity": complexity["time_complexity"],
            "space_complexity": complexity["space_complexity"],
            "loop_depth": complexity["loop_depth"],
            "uses_recursion": complexity["uses_recursion"],
            "lines_of_code": complexity["lines_of_code"],
            "observations": complexity["observations"],
        })

    num_probs = max(1, len(problem_defs))
    avg_score_pct = round(total_pct_sum / num_probs, 1)
    avg_time_ms = int(round(sum(runtime_samples) / len(runtime_samples))) if runtime_samples else 0
    return solved_count, avg_score_pct, avg_time_ms, peak_mem_overall, detailed_problems


def _get_effective_problem_defs(db: Session, sess: LabSession) -> List[Dict[str, Any]]:
    prob_rows = _get_session_problem_rows(db, sess.lab_session_id)
    if prob_rows:
        return [
            {
                "problem_id": p.problem_id,
                "title": p.title,
                "max_score": lsp.max_score,
            }
            for lsp, p in prob_rows
        ]
    # Fallback to distinct problems actually submitted in this session
    sub_pids = [
        r[0]
        for r in db.query(Job.problem_id)
        .filter(Job.lab_session_id == sess.lab_session_id, Job.problem_id.isnot(None))
        .distinct()
        .all()
    ]
    if not sub_pids:
        return []
    probs = db.query(Problem).filter(Problem.problem_id.in_(sub_pids)).order_by(Problem.problem_id.asc()).all()
    return [{"problem_id": p.problem_id, "title": p.title, "max_score": 100} for p in probs]


def _compute_leaderboard(db: Session, sess: LabSession) -> tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    problem_defs = _get_effective_problem_defs(db, sess)
    eval_rows = (
        db.query(StudentEvaluation)
        .filter(StudentEvaluation.lab_session_id == sess.lab_session_id)
        .all()
    )
    eval_by_student = {e.student_id: e for e in eval_rows}

    job_submitters = {
        r[0]
        for r in db.query(Job.user_id)
        .filter(Job.lab_session_id == sess.lab_session_id)
        .distinct()
        .all()
    }
    participant_ids = sorted(set(eval_by_student.keys()) | job_submitters)
    users_map = {
        u.user_id: u
        for u in db.query(User).filter(User.user_id.in_(participant_ids)).all()
    } if participant_ids else {}

    board: List[Dict[str, Any]] = []
    for sid in participant_ids:
        u = users_map.get(sid)
        se = eval_by_student.get(sid)
        solved, avg_score, avg_ms, peak_kib, detailed_probs = _compute_student_problem_outcomes(
            db, sess, sid, problem_defs
        )
        # Keep stored total_score / problems_solved synchronized
        if se:
            int_score = int(round(avg_score))
            if se.problems_solved != solved or se.total_score != int_score:
                se.problems_solved = solved
                se.total_score = int_score

        eval_status = se.status if se else "in_progress"
        strikes = se.tab_switch_strikes if se else 0
        eval_submitted_at = se.submitted_at if se else None

        # Aggregate problem submission timings & attempts across all session problems
        scoring_probs = [p for p in detailed_probs if p.get("score_pct", 0) > 0 and p.get("submitted_at")]
        all_attempted = [p for p in detailed_probs if p.get("attempts_count", 0) > 0 and p.get("submitted_at")]
        timing_basis = scoring_probs if scoring_probs else all_attempted
        cumulative_submit_seconds = (
            sum(int(p.get("elapsed_s", 0)) for p in timing_basis)
            if timing_basis
            else 999999999
        )
        last_problem_submit_at = max((p["submitted_at"] for p in timing_basis), default=None)
        total_attempts = sum(int(p.get("attempts_count", 0)) for p in detailed_probs)
        display_sub_dt = last_problem_submit_at or _ensure_utc(eval_submitted_at)

        if timing_basis:
            mins, secs = divmod(cumulative_submit_seconds, 60)
            hrs, mins = divmod(mins, 60)
            cumulative_time_label = f"{hrs}h {mins}m {secs}s" if hrs > 0 else f"{mins}m {secs}s"
        else:
            cumulative_time_label = "-"

        board.append({
            "student_id": sid,
            "student_name": u.full_name if u else sid,
            "problems_solved": solved,
            "total_problems": len(problem_defs),
            "total_score": avg_score,
            "avg_time_ms": avg_ms,
            "peak_memory_kib": peak_kib,
            "tab_switch_strikes": strikes,
            "status": eval_status,
            "started_at": _ensure_utc(se.started_at) if se else None,
            "submitted_at": _ensure_utc(eval_submitted_at),
            "submitted_at_ist": _fmt_ist(eval_submitted_at),
            "last_problem_submit_at": last_problem_submit_at,
            "problem_submit_ist": _fmt_ist(display_sub_dt),
            "cumulative_submit_seconds": cumulative_submit_seconds,
            "cumulative_time_label": cumulative_time_label,
            "total_attempts": total_attempts,
        })

    if participant_ids:
        db.commit()

    far_future = datetime(9999, 12, 31, tzinfo=timezone.utc)
    board.sort(
        key=lambda r: (
            1 if r["status"] == "disqualified" else 0,
            -r["problems_solved"],
            -r["total_score"],
            r["tab_switch_strikes"],
            r["cumulative_submit_seconds"],
            r["last_problem_submit_at"] or far_future,
            r["total_attempts"],
            r["avg_time_ms"] if r["avg_time_ms"] > 0 else 9999999,
            r["peak_memory_kib"] if r["peak_memory_kib"] > 0 else 9999999,
            r["submitted_at"] or far_future,
            r["student_id"],
        )
    )
    for idx, entry in enumerate(board, start=1):
        entry["rank"] = idx

    return board, problem_defs


def _count_eligible_students(db: Session, sess: LabSession) -> int:
    return len(_get_eligible_student_ids(db, sess))


def _build_faculty_report_payload(db: Session, sess: LabSession) -> Dict[str, Any]:
    leaderboard, problem_defs = _compute_leaderboard(db, sess)
    fac_obj = db.query(User).filter(User.user_id == sess.faculty_id).first()
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    closes_naive = _to_naive_utc(sess.closes_at)
    opens_naive = _to_naive_utc(sess.opens_at)
    status_label = "ACTIVE" if opens_naive <= now_naive <= closes_naive else ("UPCOMING" if now_naive < opens_naive else "COMPLETED")

    session_jobs = (
        db.query(Job)
        .filter(Job.lab_session_id == sess.lab_session_id)
        .all()
    )
    queued_jobs_count = sum(1 for j in session_jobs if j.state == "queued")
    disqualified_count = sum(1 for r in leaderboard if r["status"] == "disqualified")
    total_strikes = sum(r["tab_switch_strikes"] for r in leaderboard)
    avg_score = round(sum(r["total_score"] for r in leaderboard) / len(leaderboard), 1) if leaderboard else 0.0
    total_ac = sum(r["problems_solved"] for r in leaderboard)
    total_possible = len(leaderboard) * max(1, len(problem_defs))
    pass_rate = round((total_ac / total_possible) * 100.0, 1) if leaderboard else 0.0

    # Build problem-wise aggregate summary
    prob_stats: List[Dict[str, Any]] = []
    for pdef in problem_defs:
        pid = pdef["problem_id"]
        p_jobs = [j for j in session_jobs if j.problem_id == pid]
        accepted_students = set()
        att_times: List[int] = []
        time_complexities: Dict[str, int] = {}

        for j in p_jobs:
            att = (
                db.query(Attempt)
                .filter(Attempt.job_id == j.job_id)
                .order_by(Attempt.attempt_no.desc())
                .first()
            )
            if att and (att.verdict or "").upper() == "ACCEPTED":
                accepted_students.add(j.user_id)
            if att:
                tr_list = db.query(TestResult).filter(TestResult.attempt_id == att.attempt_id).all()
                if tr_list:
                    att_times.append(sum(r.time_ms or 0 for r in tr_list))
            if j.payload_path and os.path.exists(j.payload_path):
                try:
                    with open(j.payload_path, "r", encoding="utf-8", errors="replace") as f:
                        comp = analyze_code_complexity(f.read(65536), _detect_lang_from_path(j.payload_path))
                    tc_lbl = comp["time_complexity"]
                    time_complexities[tc_lbl] = time_complexities.get(tc_lbl, 0) + 1
                except Exception:
                    pass

        dominant_tc = max(time_complexities.items(), key=lambda x: x[1])[0] if time_complexities else "N/A"
        denom = max(1, len(leaderboard))
        prob_stats.append({
            "problem_id": pid,
            "title": pdef["title"],
            "attempts_count": len(p_jobs),
            "accepted_count": len(accepted_students),
            "pass_rate_pct": round((len(accepted_students) / denom) * 100.0, 1) if leaderboard else 0.0,
            "avg_runtime_ms": int(round(sum(att_times) / len(att_times))) if att_times else 0,
            "dominant_time_complexity": dominant_tc,
        })

    # Build chronological strike logs
    evals = db.query(StudentEvaluation).filter(StudentEvaluation.lab_session_id == sess.lab_session_id).all()
    user_names = {r["student_id"]: r["student_name"] for r in leaderboard}
    strike_logs: List[Dict[str, Any]] = []
    for se in evals:
        try:
            entries = json.loads(se.strike_log_json or "[]")
        except Exception:
            entries = []
        for idx, item in enumerate(entries, start=1):
            strike_logs.append({
                "student_id": se.student_id,
                "student_name": user_names.get(se.student_id, se.student_id),
                "strike_number": idx,
                "timestamp": item.get("timestamp"),
                "timestamp_ist": item.get("timestamp_ist") or "-",
                "reason": item.get("reason") or "Tab switch / focus lost",
            })

    return {
        "session": {
            "id": sess.lab_session_id,
            "title": sess.title,
            "session_type": sess.kind,
            "faculty_id": sess.faculty_id,
            "faculty_name": fac_obj.full_name if fac_obj else sess.faculty_id,
            "opens_at": _ensure_utc(sess.opens_at),
            "closes_at": _ensure_utc(sess.closes_at),
            "opens_at_ist": _fmt_ist(sess.opens_at),
            "closes_at_ist": _fmt_ist(sess.closes_at),
            "cpu_milli": sess.cpu_milli,
            "ram_mib": sess.ram_mib,
            "vram_mib": getattr(sess, "vram_mib", 0) or 0,
            "per_job_cpu_milli": getattr(sess, "per_job_cpu_milli", 500) or 500,
            "per_job_ram_mib": getattr(sess, "per_job_ram_mib", 256) or 256,
            "per_job_vram_mib": getattr(sess, "per_job_vram_mib", 0) or 0,
            "max_tab_switches": getattr(sess, "max_tab_switches", 3) or 3,
            "allow_public_cases_after_end": bool(getattr(sess, "allow_public_cases_after_end", True)),
            "status_label": status_label,
        },
        "summary": {
            "eligible_count": _count_eligible_students(db, sess),
            "participants_count": len(leaderboard),
            "total_submissions": len(session_jobs),
            "queued_jobs_count": queued_jobs_count,
            "avg_score_pct": avg_score,
            "pass_rate_pct": pass_rate,
            "total_tab_strikes": total_strikes,
            "disqualified_count": disqualified_count,
        },
        "problems": prob_stats,
        "leaderboard": leaderboard,
        "strike_logs": strike_logs,
    }


def _build_student_report_payload(db: Session, sess: LabSession, student_id: str) -> Dict[str, Any]:
    leaderboard, problem_defs = _compute_leaderboard(db, sess)
    student_user = db.query(User).filter(User.user_id == student_id).first()
    if not student_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Student '{student_id}' not found")

    fac_obj = db.query(User).filter(User.user_id == sess.faculty_id).first()
    se = (
        db.query(StudentEvaluation)
        .filter(
            StudentEvaluation.lab_session_id == sess.lab_session_id,
            StudentEvaluation.student_id == student_id,
        )
        .first()
    )
    solved, avg_score, avg_ms, peak_kib, detailed_problems = _compute_student_problem_outcomes(
        db, sess, student_id, problem_defs
    )

    rank_num = "-"
    for row in leaderboard:
        if row["student_id"] == student_id:
            rank_num = row["rank"]
            break

    time_counts: Dict[str, int] = {}
    space_counts: Dict[str, int] = {}
    for p in detailed_problems:
        tc = p.get("time_complexity")
        sc = p.get("space_complexity")
        if tc and tc != "N/A":
            time_counts[tc] = time_counts.get(tc, 0) + 1
        if sc and sc != "N/A":
            space_counts[sc] = space_counts.get(sc, 0) + 1

    dom_time = max(time_counts.items(), key=lambda x: x[1])[0] if time_counts else "N/A"
    dom_space = max(space_counts.items(), key=lambda x: x[1])[0] if space_counts else "N/A"

    try:
        strikes_log = json.loads(se.strike_log_json or "[]") if se else []
    except Exception:
        strikes_log = []

    return {
        "session": {
            "id": sess.lab_session_id,
            "title": sess.title,
            "session_type": sess.kind,
            "faculty_id": sess.faculty_id,
            "faculty_name": fac_obj.full_name if fac_obj else sess.faculty_id,
            "opens_at": _ensure_utc(sess.opens_at),
            "closes_at": _ensure_utc(sess.closes_at),
            "opens_at_ist": _fmt_ist(sess.opens_at),
            "closes_at_ist": _fmt_ist(sess.closes_at),
            "cpu_milli": sess.cpu_milli,
            "ram_mib": sess.ram_mib,
            "max_tab_switches": getattr(sess, "max_tab_switches", 3) or 3,
        },
        "student": {
            "user_id": student_user.user_id,
            "full_name": student_user.full_name,
            "email": student_user.email,
            "mobile_number": student_user.mobile_number,
        },
        "summary": {
            "rank": rank_num,
            "total_participants": len(leaderboard),
            "problems_solved": solved,
            "total_problems": len(problem_defs),
            "total_score": avg_score,
            "avg_time_ms": avg_ms,
            "peak_memory_kib": peak_kib,
            "tab_switch_strikes": se.tab_switch_strikes if se else 0,
            "eval_status": se.status if se else "not_started",
            "started_at_ist": _fmt_ist(se.started_at) if se else "-",
            "finished_at_ist": _fmt_ist(se.submitted_at) if se else "-",
            "dominant_time_complexity": dom_time,
            "dominant_space_complexity": dom_space,
            "strike_logs": strikes_log,
        },
        "problems": detailed_problems,
    }


# ---------------------------------------------------------------------------
# CRUD Endpoints
# ---------------------------------------------------------------------------

@router.get("", response_model=List[LabSessionItem])
def list_lab_sessions(
    db: Session = Depends(get_db),
    current_user: Optional[SessionUser] = Depends(get_current_user_optional),
):
    """
    Lists lab/exam evaluation sessions.
    - Students see ONLY sessions assigned to them by their mapped faculty advisor.
    - Faculty see ALL ACTIVE and UPCOMING sessions across faculties, plus COMPLETED
      history belonging to the signed-in faculty only.
    - Admin sees all sessions across all faculties.
    """
    sessions = db.query(LabSession).order_by(LabSession.opens_at.desc()).all()
    faculty_names = {
        u.user_id: u.full_name
        for u in db.query(User).filter(User.role.in_(["faculty", "admin"])).all()
    }

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role) if current_user else None
    if role_val == "student" and current_user:
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        sessions = [s for s in sessions if _is_student_eligible(db, s, student_row)]

    items = [
        _build_session_item(db, s, current_user=current_user, faculty_names=faculty_names)
        for s in sessions
    ]
    if role_val == "faculty" and current_user:
        items = [
            item
            for item in items
            if item.status_label in ("ACTIVE", "UPCOMING") or item.faculty_id == current_user.user_id
        ]

    # Order Active first, Upcoming second, Completed history descending
    priority_order = {"ACTIVE": 0, "UPCOMING": 1, "COMPLETED": 2}
    items.sort(key=lambda x: (priority_order.get(x.status_label, 3), -x.opens_at.timestamp()))
    return items


LAB_FIXED_CPU_MILLI = 1000
LAB_FIXED_RAM_MIB = 256
LAB_FIXED_PER_JOB_CPU_MILLI = 500
LAB_FIXED_PER_JOB_RAM_MIB = 128


@router.post("", response_model=LabSessionItem, status_code=status.HTTP_201_CREATED)
def create_lab_session(
    req: CreateLabSessionRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"])),
):
    """Schedules a new lab or exam evaluation session with strict resource caps & problem assignments."""
    if req.kind not in ("exam", "lab"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="kind must be 'exam' or 'lab'")

    opens_naive = _to_naive_utc(req.opens_at)
    closes_naive = _to_naive_utc(req.closes_at)
    if closes_naive <= opens_naive:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="closes_at must be strictly after opens_at")

    if req.kind == "lab":
        # Normal Lab sessions (Class 2 low priority) use a fixed lower resource pool than Evaluations
        eff_cpu_milli = LAB_FIXED_CPU_MILLI
        eff_ram_mib = LAB_FIXED_RAM_MIB
        eff_vram_mib = 0
        eff_per_job_cpu = LAB_FIXED_PER_JOB_CPU_MILLI
        eff_per_job_ram = LAB_FIXED_PER_JOB_RAM_MIB
        eff_per_job_vram = 0
    else:
        eff_cpu_milli = req.cpu_milli
        eff_ram_mib = req.ram_mib
        eff_vram_mib = req.vram_mib
        eff_per_job_cpu = req.per_job_cpu_milli
        eff_per_job_ram = req.per_job_ram_mib
        eff_per_job_vram = req.per_job_vram_mib
        if eff_per_job_cpu > eff_cpu_milli or eff_per_job_ram > eff_ram_mib or eff_per_job_vram > eff_vram_mib:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Per-job resource slice cannot exceed total session CPU/RAM/VRAM budget.",
            )

    target_scope = req.target_scope if req.target_scope in ("all_mapped", "selected") else "all_mapped"

    new_sess = LabSession(
        faculty_id=current_user.user_id,
        title=req.title.strip(),
        kind=req.kind,
        opens_at=opens_naive,
        closes_at=closes_naive,
        cpu_milli=eff_cpu_milli,
        ram_mib=eff_ram_mib,
        vram_mib=eff_vram_mib,
        per_job_cpu_milli=eff_per_job_cpu,
        per_job_ram_mib=eff_per_job_ram,
        per_job_vram_mib=eff_per_job_vram,
        max_tab_switches=req.max_tab_switches,
        target_scope=target_scope,
        allow_public_cases_after_end=req.allow_public_cases_after_end,
        description=(req.description or "").strip() or None,
    )
    db.add(new_sess)
    db.flush()

    if req.problem_ids:
        existing_pids = {
            p.problem_id
            for p in db.query(Problem.problem_id).filter(Problem.problem_id.in_(req.problem_ids)).all()
        }
        for order_idx, pid in enumerate(dict.fromkeys(req.problem_ids), start=1):
            if pid in existing_pids:
                db.add(LabSessionProblem(
                    lab_session_id=new_sess.lab_session_id,
                    problem_id=pid,
                    problem_order=order_idx,
                    max_score=100,
                ))

    if req.student_ids:
        valid_sids = {
            u.user_id
            for u in db.query(User.user_id).filter(User.user_id.in_(req.student_ids), User.role == "student").all()
        }
        for sid in dict.fromkeys(req.student_ids):
            if sid in valid_sids:
                db.add(LabSessionStudent(lab_session_id=new_sess.lab_session_id, student_id=sid))

    db.commit()
    db.refresh(new_sess)
    return _build_session_item(db, new_sess, current_user=current_user)


@router.put("/{session_id}", response_model=LabSessionItem)
def update_lab_session(
    session_id: int,
    req: UpdateLabSessionRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"])),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    if current_user.role != "admin" and sess.faculty_id != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner or admin can update")

    if req.title is not None:
        sess.title = req.title.strip()
    if req.kind is not None and req.kind in ("exam", "lab"):
        sess.kind = req.kind
    if req.opens_at is not None:
        sess.opens_at = _to_naive_utc(req.opens_at)
    if req.closes_at is not None:
        sess.closes_at = _to_naive_utc(req.closes_at)
    if _to_naive_utc(sess.closes_at) <= _to_naive_utc(sess.opens_at):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="closes_at must be strictly after opens_at")

    if sess.kind == "lab":
        sess.cpu_milli = LAB_FIXED_CPU_MILLI
        sess.ram_mib = LAB_FIXED_RAM_MIB
        sess.vram_mib = 0
        sess.per_job_cpu_milli = LAB_FIXED_PER_JOB_CPU_MILLI
        sess.per_job_ram_mib = LAB_FIXED_PER_JOB_RAM_MIB
        sess.per_job_vram_mib = 0
    else:
        if req.cpu_milli is not None:
            sess.cpu_milli = req.cpu_milli
        if req.ram_mib is not None:
            sess.ram_mib = req.ram_mib
        if req.vram_mib is not None:
            sess.vram_mib = req.vram_mib
        if req.per_job_cpu_milli is not None:
            sess.per_job_cpu_milli = req.per_job_cpu_milli
        if req.per_job_ram_mib is not None:
            sess.per_job_ram_mib = req.per_job_ram_mib
        if req.per_job_vram_mib is not None:
            sess.per_job_vram_mib = req.per_job_vram_mib
        if (
            sess.per_job_cpu_milli > sess.cpu_milli
            or sess.per_job_ram_mib > sess.ram_mib
            or (getattr(sess, "per_job_vram_mib", 0) or 0) > (getattr(sess, "vram_mib", 0) or 0)
        ):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Per-job slice cannot exceed session budget")

    if req.max_tab_switches is not None:
        sess.max_tab_switches = req.max_tab_switches
    if req.target_scope is not None and req.target_scope in ("all_mapped", "selected"):
        sess.target_scope = req.target_scope
    if req.allow_public_cases_after_end is not None:
        sess.allow_public_cases_after_end = req.allow_public_cases_after_end
    if req.description is not None:
        sess.description = req.description.strip() or None

    if req.problem_ids is not None:
        db.query(LabSessionProblem).filter(LabSessionProblem.lab_session_id == session_id).delete(synchronize_session=False)
        existing_pids = {
            p.problem_id
            for p in db.query(Problem.problem_id).filter(Problem.problem_id.in_(req.problem_ids)).all()
        } if req.problem_ids else set()
        for order_idx, pid in enumerate(dict.fromkeys(req.problem_ids), start=1):
            if pid in existing_pids:
                db.add(LabSessionProblem(
                    lab_session_id=session_id,
                    problem_id=pid,
                    problem_order=order_idx,
                    max_score=100,
                ))

    if req.student_ids is not None:
        db.query(LabSessionStudent).filter(LabSessionStudent.lab_session_id == session_id).delete(synchronize_session=False)
        valid_sids = {
            u.user_id
            for u in db.query(User.user_id).filter(User.user_id.in_(req.student_ids), User.role == "student").all()
        } if req.student_ids else set()
        for sid in dict.fromkeys(req.student_ids):
            if sid in valid_sids:
                db.add(LabSessionStudent(lab_session_id=session_id, student_id=sid))

    early_ended = False
    if req.student_ids is not None or req.target_scope is not None:
        db.flush()
        early_ended = _auto_close_session_if_all_finished(db, sess)

    db.commit()
    db.refresh(sess)
    if early_ended:
        _notify_session_resources_released()
    return _build_session_item(db, sess, current_user=current_user)


@router.delete("/{session_id}")
def delete_lab_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"])),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")
    if current_user.role != "admin" and sess.faculty_id != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only session owner or admin can delete")

    # Detach historical job references safely before removing session
    db.query(Job).filter(Job.lab_session_id == session_id).update({Job.lab_session_id: None}, synchronize_session=False)
    db.delete(sess)
    db.commit()
    return {"message": f"Lab session #{session_id} deleted", "deleted": True}


# ---------------------------------------------------------------------------
# Live Proctored Evaluation Lifecycle (Start, Tab-Lock Strike, Finish)
# ---------------------------------------------------------------------------

@router.post("/{session_id}/start")
def start_evaluation(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """Starts or resumes a student's timed lab exam evaluation with server-synced countdown and assigned problems."""
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    if sess.kind != "exam":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Proctored evaluation mode applies only to Lab Exams; standard Lab Sessions run in Code Arena.",
        )

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    now_utc = datetime.now(timezone.utc)
    now_naive = now_utc.replace(tzinfo=None)
    opens_naive = _to_naive_utc(sess.opens_at)
    closes_naive = _to_naive_utc(sess.closes_at)

    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not eligible for this evaluation (mapped to a different faculty or roster).",
            )
        if now_naive < opens_naive:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Evaluation opens at {_fmt_ist(sess.opens_at)}.",
            )

    se = (
        db.query(StudentEvaluation)
        .filter(
            StudentEvaluation.lab_session_id == session_id,
            StudentEvaluation.student_id == current_user.user_id,
        )
        .first()
    )

    if not se and now_naive <= closes_naive:
        se = StudentEvaluation(
            lab_session_id=session_id,
            student_id=current_user.user_id,
            status="in_progress",
            started_at=now_naive,
        )
        db.add(se)
        db.commit()
        db.refresh(se)
    elif se and se.status == "in_progress" and now_naive > closes_naive:
        # Window expired while student had an active evaluation; auto-finalize it
        problem_defs = _get_effective_problem_defs(db, sess)
        solved, avg_score, _, _, _ = _compute_student_problem_outcomes(db, sess, current_user.user_id, problem_defs)
        se.status = "auto_submitted"
        se.submitted_at = closes_naive
        se.problems_solved = solved
        se.total_score = int(round(avg_score))
        db.commit()
        db.refresh(se)

    if not se and now_naive > closes_naive:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This evaluation window has already ended.",
        )

    is_disqualified_while_active = (
        role_val == "student"
        and se is not None
        and se.status == "disqualified"
        and now_naive <= closes_naive
    )

    # Assemble problems: sample cases visible during exam; private cases unlock only after exam ends
    prob_rows = _get_session_problem_rows(db, session_id)
    problems_payload: List[Dict[str, Any]] = []

    if not is_disqualified_while_active:
        for idx, (lsp, p) in enumerate(prob_rows, start=1):
            private_locked, unlock_at = check_private_cases_lock(db, p.problem_id, user=current_user, session_id=session_id)
            tcs = db.query(TestCase).filter(TestCase.problem_id == p.problem_id).order_by(TestCase.case_no.asc()).all()
            tc_list = []
            for tc in tcs:
                s_in = None
                s_out = None
                if tc.is_sample or not private_locked:
                    try:
                        if os.path.exists(tc.input_path):
                            with open(tc.input_path, "r", encoding="utf-8") as f:
                                s_in = f.read()
                        if os.path.exists(tc.expected_path):
                            with open(tc.expected_path, "r", encoding="utf-8") as f:
                                s_out = f.read()
                    except Exception:
                        pass
                tc_list.append({
                    "case_no": tc.case_no,
                    "is_sample": tc.is_sample,
                    "sample_input": s_in,
                    "sample_output": s_out,
                })

            latest_job = (
                db.query(Job)
                .filter(
                    Job.lab_session_id == session_id,
                    Job.user_id == current_user.user_id,
                    Job.problem_id == p.problem_id,
                )
                .order_by(Job.job_id.desc())
                .first()
            )
            latest_verdict = None
            if latest_job:
                att = db.query(Attempt).filter(Attempt.job_id == latest_job.job_id).order_by(Attempt.attempt_no.desc()).first()
                latest_verdict = att.verdict if att and att.verdict else latest_job.state.upper()

            problems_payload.append({
                "problem_id": p.problem_id,
                "display_number": idx,
                "title": p.title,
                "description": p.description,
                "time_limit_ms": p.time_limit_ms,
                "memory_limit_mib": p.memory_limit_mib,
                "problem_order": lsp.problem_order,
                "max_score": lsp.max_score,
                "public_cases_locked": False,
                "public_cases_unlock_at": None,
                "private_cases_locked": private_locked,
                "private_cases_unlock_at": unlock_at,
                "test_cases": tc_list,
                "latest_verdict": latest_verdict,
                "latest_job_id": latest_job.job_id if latest_job else None,
            })

    remaining_seconds = max(0, int((closes_naive - now_naive).total_seconds()))
    try:
        strike_logs = json.loads(se.strike_log_json or "[]") if se else []
    except Exception:
        strike_logs = []

    return {
        "session": _build_session_item(db, sess, current_user=current_user),
        "eval": {
            "eval_id": se.eval_id if se else None,
            "status": se.status if se else "in_progress",
            "locked": se.status in ("submitted", "auto_submitted", "disqualified") if se else False,
            "suspended_until": _ensure_utc(sess.closes_at) if is_disqualified_while_active else None,
            "is_disqualified_active": is_disqualified_while_active,
            "started_at": _ensure_utc(se.started_at) if se else now_utc,
            "submitted_at": _ensure_utc(se.submitted_at) if se else None,
            "tab_switch_strikes": se.tab_switch_strikes if se else 0,
            "max_tab_switches": getattr(sess, "max_tab_switches", 3) or 3,
            "total_score": se.total_score if se else 0,
            "problems_solved": se.problems_solved if se else 0,
            "strike_logs": strike_logs,
        },
        "server_now": now_utc,
        "closes_at": _ensure_utc(sess.closes_at),
        "remaining_seconds": remaining_seconds,
        "problems": problems_payload,
    }


def _assert_session_run_eligible(
    db: Session,
    session_id: int,
    current_user: SessionUser,
) -> LabSession:
    """Validates session existence, student eligibility, active window, and exam lock state."""
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    opens_naive = _to_naive_utc(sess.opens_at)
    closes_naive = _to_naive_utc(sess.closes_at)

    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not eligible for this evaluation")
        if not (opens_naive <= now_naive <= closes_naive):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Session window is not currently active")
        if sess.kind == "exam":
            se = db.query(StudentEvaluation).filter(
                StudentEvaluation.lab_session_id == session_id,
                StudentEvaluation.student_id == current_user.user_id,
            ).first()
            if se and se.status in ("submitted", "auto_submitted", "disqualified"):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Evaluation locked ({se.status})")
    return sess


def _compile_and_execute_inputs(
    language: str,
    source_code: str,
    cases: List[tuple],
    timeout_s: float = 4.0,
) -> Dict[str, Any]:
    """
    Compiles strictly under the selected language and executes against provided
    (case_no, stdin_text, expected_text_or_None) tuples inside an isolated temp sandbox.
    """
    lang = (language or "python").strip().lower()
    if not (source_code or "").strip():
        return {"compile_ok": False, "compile_log": "Source code cannot be empty.", "results": []}

    try:
        with _SANDBOX_TEST_SEMAPHORE:
            with tempfile.TemporaryDirectory(prefix="cro_sample_", ignore_cleanup_errors=True) as tmp:
                work_dir = Path(tmp)
                if lang in ("cpp", "c++"):
                    src_file = work_dir / "solution.cpp"
                elif lang == "c":
                    src_file = work_dir / "solution.c"
                elif lang == "java":
                    m = re.search(r"public\s+class\s+([A-Za-z0-9_]+)", source_code) or re.search(r"\bclass\s+([A-Za-z0-9_]+)", source_code)
                    cls = m.group(1) if m else "Main"
                    src_file = work_dir / f"{cls}.java"
                else:
                    src_file = work_dir / "solution.py"

                with open(src_file, "w", encoding="utf-8") as f:
                    f.write(source_code)

                bin_path = work_dir / "solution_bin"
                compile_ok, compile_log = code_evaluator.compile_source(src_file, bin_path)
                if not compile_ok:
                    return {"compile_ok": False, "compile_log": compile_log, "results": []}

                if lang in ("c", "cpp", "c++"):
                    exe_bin = bin_path if bin_path.exists() else bin_path.with_suffix(".exe")
                    cmd = [str(exe_bin)]
                elif lang == "java":
                    cmd = ["java", "-cp", str(work_dir), "-Xmx256m", src_file.stem]
                else:
                    cmd = [sys.executable, str(src_file)]

                def _norm(txt: str) -> str:
                    lines = [ln.strip() for ln in (txt or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")]
                    while lines and not lines[-1]:
                        lines.pop()
                    return "\n".join(lines)

                results = []
                for case_no, in_txt, exp_txt in cases:
                    t0 = datetime.now(timezone.utc)
                    end_reason = "completed"
                    try:
                        proc = subprocess.run(
                            cmd,
                            input=in_txt,
                            stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE,
                            text=True,
                            encoding="utf-8",
                            errors="replace",
                            cwd=str(work_dir),
                            timeout=timeout_s,
                        )
                        elapsed_ms = int((datetime.now(timezone.utc) - t0).total_seconds() * 1000)
                        actual = proc.stdout or ""
                        err = proc.stderr or ""
                        if proc.returncode != 0:
                            verdict = "Runtime Error"
                            passed = False
                            end_reason = "runtime_error"
                        elif exp_txt is not None:
                            if _norm(actual) == _norm(exp_txt):
                                verdict = "Accepted"
                                passed = True
                            else:
                                verdict = "Wrong Answer"
                                passed = False
                        else:
                            verdict = "Completed"
                            passed = True
                    except subprocess.TimeoutExpired:
                        elapsed_ms = int(timeout_s * 1000)
                        actual = ""
                        err = f"Time Limit Exceeded ({timeout_s:.1f}s)"
                        verdict = "Time Limit Exceeded"
                        passed = False
                        end_reason = "timeout"

                    results.append({
                        "case_no": case_no,
                        "input": in_txt,
                        "expected_output": exp_txt if exp_txt is not None else "",
                        "actual_output": actual,
                        "stderr": err,
                        "verdict": verdict,
                        "passed": passed,
                        "time_ms": elapsed_ms,
                        "end_reason": end_reason,
                    })

        return {"compile_ok": True, "compile_log": compile_log, "results": results}
    except Exception as exc:
        return {"compile_ok": False, "compile_log": f"Sandbox runner error: {exc}", "results": []}


@router.post("/{session_id}/run-sample")
def run_public_sample_cases(
    session_id: int,
    req: RunSampleRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """
    Compiles strictly under the selected language and runs ONLY public sample test cases
    (is_sample=True), returning actual outputs so students can test during evaluation.
    Never exposes or executes hidden/private test cases.
    """
    _assert_session_run_eligible(db, session_id, current_user)

    prob = db.query(Problem).filter(Problem.problem_id == req.problem_id).first()
    if not prob:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Problem not found")

    sample_cases = (
        db.query(TestCase)
        .filter(TestCase.problem_id == req.problem_id, TestCase.is_sample == True)
        .order_by(TestCase.case_no.asc())
        .all()
    )
    if not sample_cases:
        return {"compile_ok": True, "compile_log": "", "results": [], "message": "No public sample test cases defined."}

    loaded_cases: List[tuple] = []
    for tc in sample_cases:
        in_txt = ""
        exp_txt = ""
        try:
            if os.path.exists(tc.input_path):
                with open(tc.input_path, "r", encoding="utf-8") as f:
                    in_txt = f.read()
            if os.path.exists(tc.expected_path):
                with open(tc.expected_path, "r", encoding="utf-8") as f:
                    exp_txt = f.read()
        except Exception:
            pass
        loaded_cases.append((tc.case_no, in_txt, exp_txt))

    timeout_s = max(2.0, min(10.0, (prob.time_limit_ms or 2000) / 1000.0))
    return _compile_and_execute_inputs(req.language, req.source_code, loaded_cases, timeout_s=timeout_s)


@router.post("/{session_id}/run-custom")
def run_custom_input_case(
    session_id: int,
    req: RunCustomRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """
    Compiles strictly under the selected language and runs the student's code against
    custom stdin input during an active evaluation without submitting a graded job.
    """
    _assert_session_run_eligible(db, session_id, current_user)

    timeout_s = 4.0
    if req.problem_id is not None:
        prob = db.query(Problem).filter(Problem.problem_id == req.problem_id).first()
        if prob and prob.time_limit_ms:
            timeout_s = max(2.0, min(10.0, prob.time_limit_ms / 1000.0))

    exec_out = _compile_and_execute_inputs(
        req.language,
        req.source_code,
        [(1, req.custom_input or "", None)],
        timeout_s=timeout_s,
    )
    if not exec_out["compile_ok"]:
        return {
            "compile_ok": False,
            "compile_log": exec_out["compile_log"],
            "stdout": "",
            "stderr": exec_out["compile_log"],
            "time_ms": 0,
            "end_reason": "compile_error",
        }
    res = exec_out["results"][0]
    return {
        "compile_ok": True,
        "compile_log": exec_out["compile_log"],
        "stdout": res["actual_output"],
        "stderr": res["stderr"],
        "time_ms": res["time_ms"],
        "end_reason": res["end_reason"],
    }


@router.post("/{session_id}/tab-strike")
def record_tab_strike(
    session_id: int,
    req: Optional[TabStrikeRequest] = None,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """Records 1 tab-switch violation strike (applies strictly to lab exams). Auto-disqualifies/locks once max_tab_switches is reached."""
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")
    if sess.kind != "exam":
        return {"tab_switch_strikes": 0, "max_tab_switches": 0, "locked": False, "status": "in_progress", "message": "Tab lock applies only to exams."}

    se = (
        db.query(StudentEvaluation)
        .filter(
            StudentEvaluation.lab_session_id == session_id,
            StudentEvaluation.student_id == current_user.user_id,
        )
        .first()
    )
    now_utc = datetime.now(timezone.utc)
    now_naive = now_utc.replace(tzinfo=None)

    if not se:
        se = StudentEvaluation(
            lab_session_id=session_id,
            student_id=current_user.user_id,
            status="in_progress",
            started_at=now_naive,
        )
        db.add(se)
        db.flush()

    max_strikes = getattr(sess, "max_tab_switches", 3) or 3
    if se.status in ("submitted", "auto_submitted", "disqualified"):
        return {
            "tab_switch_strikes": se.tab_switch_strikes,
            "max_tab_switches": max_strikes,
            "locked": True,
            "status": se.status,
            "message": f"Evaluation already locked ({se.status}).",
        }

    try:
        logs = json.loads(se.strike_log_json or "[]")
    except Exception:
        logs = []

    reason = (req.reason if req and req.reason else "Browser tab switched or window lost focus").strip()
    se.tab_switch_strikes += 1
    logs.append({
        "strike": se.tab_switch_strikes,
        "timestamp": now_utc.isoformat(),
        "timestamp_ist": _fmt_ist(now_utc),
        "reason": reason,
    })
    se.strike_log_json = json.dumps(logs)

    locked_now = False
    early_ended = False
    if se.tab_switch_strikes >= max_strikes:
        se.status = "disqualified"
        se.submitted_at = now_naive
        problem_defs = _get_effective_problem_defs(db, sess)
        solved, avg_score, _, _, _ = _compute_student_problem_outcomes(db, sess, current_user.user_id, problem_defs)
        se.problems_solved = solved
        se.total_score = int(round(avg_score))
        locked_now = True
        early_ended = _auto_close_session_if_all_finished(db, sess)

    db.commit()
    db.refresh(se)
    if early_ended:
        _notify_session_resources_released()

    return {
        "tab_switch_strikes": se.tab_switch_strikes,
        "max_tab_switches": max_strikes,
        "locked": locked_now,
        "status": se.status,
        "session_ended": early_ended,
        "strike_logs": logs,
        "message": (
            f"Tab-lock limit ({max_strikes}) exceeded. Evaluation locked and flagged."
            if locked_now
            else f"Strike {se.tab_switch_strikes} of {max_strikes} recorded for switching tab/window."
        ),
    }


@router.post("/{session_id}/finish")
def finish_evaluation(
    session_id: int,
    req: Optional[FinishEvaluationRequest] = None,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """Marks a student's evaluation submitted or auto_submitted when duration hits 0, computing latest score."""
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    se = (
        db.query(StudentEvaluation)
        .filter(
            StudentEvaluation.lab_session_id == session_id,
            StudentEvaluation.student_id == current_user.user_id,
        )
        .first()
    )
    if not se:
        se = StudentEvaluation(
            lab_session_id=session_id,
            student_id=current_user.user_id,
            status="in_progress",
            started_at=now_naive,
        )
        db.add(se)
        db.flush()

    problem_defs = _get_effective_problem_defs(db, sess)
    solved, avg_score, avg_ms, _, _ = _compute_student_problem_outcomes(
        db, sess, current_user.user_id, problem_defs
    )

    if se.status == "in_progress":
        se.status = "auto_submitted" if (req and req.auto_submitted) else "submitted"
        se.submitted_at = now_naive

    se.problems_solved = solved
    se.total_score = int(round(avg_score))
    early_ended = _auto_close_session_if_all_finished(db, sess)
    db.commit()
    db.refresh(se)
    if early_ended:
        _notify_session_resources_released()

    return {
        "eval_id": se.eval_id,
        "lab_session_id": session_id,
        "status": se.status,
        "submitted_at": _ensure_utc(se.submitted_at),
        "session_ended": early_ended,
        "session_closes_at": _ensure_utc(sess.closes_at),
        "problems_solved": se.problems_solved,
        "total_problems": len(problem_defs),
        "total_score": avg_score,
        "avg_time_ms": avg_ms,
        "tab_switch_strikes": se.tab_switch_strikes,
    }


# ---------------------------------------------------------------------------
# Leaderboard, History & Faculty/Student Reports (JSON + PDF)
# ---------------------------------------------------------------------------

@router.get("/{session_id}/leaderboard")
def get_session_leaderboard(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this session's leaderboard")
        if sess.kind == "exam":
            now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
            closes_naive = _to_naive_utc(sess.closes_at)
            se = db.query(StudentEvaluation).filter(
                StudentEvaluation.lab_session_id == session_id,
                StudentEvaluation.student_id == current_user.user_id,
            ).first()
            if se and se.status == "disqualified" and now_naive <= closes_naive:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access suspended due to disqualification until this exam finishes.",
                )

    board, problem_defs = _compute_leaderboard(db, sess)
    return {
        "session": _build_session_item(db, sess, current_user=current_user),
        "total_participants": len(board),
        "total_problems": len(problem_defs),
        "leaderboard": board,
        "server_now": datetime.now(timezone.utc),
    }


@router.get("/{session_id}/history")
def get_session_history(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """Returns preserved historical trace of submissions, verdicts, strikes, and leaderboard for a lab session."""
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this session's history")

    report = _build_faculty_report_payload(db, sess)

    jobs_q = db.query(Job).filter(Job.lab_session_id == session_id)
    if role_val == "student":
        jobs_q = jobs_q.filter(Job.user_id == current_user.user_id)
    jobs_list = jobs_q.order_by(desc(Job.submitted_at)).limit(250).all()

    prob_titles = {
        p.problem_id: p.title
        for p in db.query(Problem).all()
    }
    user_names = {
        u.user_id: u.full_name
        for u in db.query(User).all()
    }

    timeline = []
    for j in jobs_list:
        att = db.query(Attempt).filter(Attempt.job_id == j.job_id).order_by(Attempt.attempt_no.desc()).first()
        verdict = att.verdict if att and att.verdict else None
        exec_ms = 0
        if att:
            trs = db.query(TestResult).filter(TestResult.attempt_id == att.attempt_id).all()
            exec_ms = sum(r.time_ms or 0 for r in trs)
        timeline.append({
            "job_id": j.job_id,
            "user_id": j.user_id,
            "user_name": user_names.get(j.user_id, j.user_id),
            "problem_id": j.problem_id,
            "problem_title": prob_titles.get(j.problem_id) if j.problem_id else None,
            "language": _detect_lang_from_path(j.payload_path),
            "state": j.state,
            "verdict": verdict,
            "exec_time_ms": exec_ms,
            "cpu_milli": j.cpu_milli,
            "ram_mib": j.ram_mib,
            "submitted_at": _ensure_utc(j.submitted_at),
            "submitted_at_ist": _fmt_ist(j.submitted_at),
        })

    strike_logs = report["strike_logs"]
    if role_val == "student":
        strike_logs = [s for s in strike_logs if s["student_id"] == current_user.user_id]

    return {
        "session": report["session"],
        "summary": report["summary"],
        "problems": report["problems"],
        "leaderboard": report["leaderboard"],
        "strike_logs": strike_logs,
        "jobs": timeline,
    }


@router.get("/{session_id}/report/faculty")
def get_faculty_report(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"])),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")
    return _build_faculty_report_payload(db, sess)


@router.get("/{session_id}/report/faculty/pdf")
def download_faculty_report_pdf(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"])),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")
    payload = _build_faculty_report_payload(db, sess)
    pdf_bytes = build_faculty_report_pdf(payload)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="faculty_report_session_{session_id}.pdf"'
        },
    )


@router.get("/{session_id}/report/student")
def get_student_report(
    session_id: int,
    student_id: Optional[str] = Query(None, description="Optional target student_id (Faculty/Admin only)"),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    target_sid = student_id.strip() if (student_id and role_val in ("faculty", "admin")) else current_user.user_id

    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this evaluation report")

    return _build_student_report_payload(db, sess, target_sid)


@router.get("/{session_id}/report/student/pdf")
def download_student_report_pdf(
    session_id: int,
    student_id: Optional[str] = Query(None, description="Optional target student_id (Faculty/Admin only)"),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    sess = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    role_val = str(current_user.role.value if hasattr(current_user.role, "value") else current_user.role)
    target_sid = student_id.strip() if (student_id and role_val in ("faculty", "admin")) else current_user.user_id

    if role_val == "student":
        student_row = db.query(User).filter(User.user_id == current_user.user_id).first()
        if not _is_student_eligible(db, sess, student_row):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to download this evaluation report")

    payload = _build_student_report_payload(db, sess, target_sid)
    pdf_bytes = build_student_report_pdf(payload)
    safe_sid = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in target_sid)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="student_report_{safe_sid}_session_{session_id}.pdf"'
        },
    )
