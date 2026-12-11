"""
Job Management API Router (E2 & E4)
Endpoints:
- POST /api/jobs
- GET  /api/jobs
- GET  /api/jobs/{id}
- POST /api/jobs/{id}/cancel
"""
import os
import uuid
import ipaddress
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import desc

from app.core.config import settings
from app.api.deps import get_db, get_current_user
from app.engines.e4_monitoring.schemas import SessionUser, UserRole, JobState
from app.engines.e2_scheduling.schemas import WorkloadSubmission
from app.core.orchestrator import system_orchestrator
from app.models.jobs import Job
from app.models.users import JobStateHistory
from app.models.execution import Attempt, TestResult
from app.models.resources import Allocation, AllocationItem, AllocationAudit

router = APIRouter(prefix="/jobs", tags=["Jobs"])

def ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt

def normalize_client_ip(raw_ip: Optional[str]) -> str:
    """Normalizes IPv4-mapped IPv6 addresses (e.g. '::ffff:10.1.6.254' -> '10.1.6.254')."""
    if not raw_ip:
        return "127.0.0.1"
    cleaned = raw_ip.strip()
    if not cleaned:
        return "127.0.0.1"
    if "%" in cleaned:
        cleaned = cleaned.split("%", 1)[0]
    if cleaned.lower().startswith("::ffff:"):
        cleaned = cleaned[7:]
    try:
        addr = ipaddress.ip_address(cleaned)
        if isinstance(addr, ipaddress.IPv6Address):
            if addr.ipv4_mapped:
                return str(addr.ipv4_mapped)
            if str(addr) == "::1":
                return "127.0.0.1"
        return str(addr)
    except ValueError:
        return cleaned

class JobSubmitRequest(BaseModel):
    workload_type: str = Field(..., example="code_eval")
    problem_id: Optional[int] = Field(None, example=1)
    lab_session_id: Optional[int] = Field(None, example=1)
    cpu_milli: int = Field(..., ge=100, le=32000, example=1000)
    ram_mib: int = Field(..., ge=64, le=131072, example=512)
    vram_mib: int = Field(0, ge=0, le=16384, example=0)
    time_limit_s: int = Field(..., ge=1, le=1800, example=5)
    source_code: Optional[str] = Field(None, example="#include <stdio.h>\nint main() { int a, b; if (scanf(\"%d %d\", &a, &b) == 2) printf(\"%d\\n\", a + b); return 0; }")
    command: Optional[str] = Field(None, example="python3 -c 'print(\"Executing compute task\")'")
    language: Optional[str] = Field(None, example="cpp", description="'python', 'c', 'cpp', 'java'")
    custom_input: Optional[str] = Field(None, description="Custom stdin input for LeetCode-style code runner")
    client_ip: Optional[str] = Field(None, description="Client laptop LAN IP address")

class JobSubmitResponse(BaseModel):
    job_id: int
    state: str
    need_class: int
    submitted_at: datetime

class JobSummaryItem(BaseModel):
    job_id: int
    type_code: str
    user_id: str
    client_ip: Optional[str] = None
    problem_id: Optional[int] = None
    lab_session_id: Optional[int] = None
    state: str
    need_class: int
    cpu_milli: int
    ram_mib: int
    vram_mib: int
    time_limit_s: int
    submitted_at: datetime
    verdict: Optional[str] = None

class JobListResponse(BaseModel):
    total: int
    jobs: List[JobSummaryItem]

class StateHistoryItem(BaseModel):
    from_state: str
    to_state: str
    actor: str
    reason: Optional[str] = None
    at: datetime

class TestCaseResultItem(BaseModel):
    case_no: int
    verdict: str
    time_ms: int
    memory_kib: int

class AttemptDetailItem(BaseModel):
    attempt_no: int
    started_at: datetime
    ended_at: Optional[datetime] = None
    verdict: Optional[str] = None
    end_reason: Optional[str] = None
    stdout: Optional[str] = None
    stderr: Optional[str] = None
    test_results: List[TestCaseResultItem] = []

class JobDetailResponse(BaseModel):
    job_id: int
    user_id: str
    client_ip: Optional[str] = None
    type_code: str
    lab_session_id: Optional[int] = None
    state: str
    need_class: int
    retry_count: int
    resources: Dict[str, int]
    submitted_at: datetime
    history: List[StateHistoryItem]
    attempts: List[AttemptDetailItem]
    source_code: Optional[str] = None
    custom_input: Optional[str] = None
    language: Optional[str] = None

@router.post("", response_model=JobSubmitResponse, status_code=status.HTTP_201_CREATED)
def submit_job(
    req: JobSubmitRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Submits a workload request into the orchestration pipeline"""
    # Extract real client IP (supports direct TCP connection, Vite reverse proxy X-Forwarded-For, or client payload)
    client_ip = req.client_ip
    if not client_ip:
        xfwd = request.headers.get("x-forwarded-for")
        if xfwd:
            client_ip = xfwd.split(",")[0].strip()
    if not client_ip:
        xreal = request.headers.get("x-real-ip")
        if xreal:
            client_ip = xreal.strip()
    if not client_ip and request.client and request.client.host:
        client_ip = request.client.host
    client_ip = normalize_client_ip(client_ip)

    # If source code provided, save to disk payload with language-specific extension
    payload_path = None
    if req.source_code:
        payload_dir = settings.STORAGE_BASE_DIR / "submissions" / current_user.user_id
        payload_dir.mkdir(parents=True, exist_ok=True)

        # Determine language & file extension STRICTLY based on selected language
        lang = (req.language or "").strip().lower()
        import re

        if lang in ("cpp", "c++"):
            ext = ".cpp"
            filename = f"code_{uuid.uuid4().hex[:8]}.cpp"
            code_file = payload_dir / filename
        elif lang == "c":
            ext = ".c"
            filename = f"code_{uuid.uuid4().hex[:8]}.c"
            code_file = payload_dir / filename
        elif lang == "java":
            ext = ".java"
            class_match = re.search(r'public\s+class\s+([A-Za-z0-9_]+)', req.source_code)
            if class_match:
                class_name = class_match.group(1)
                sub_folder = payload_dir / f"java_{uuid.uuid4().hex[:6]}"
                sub_folder.mkdir(parents=True, exist_ok=True)
                code_file = sub_folder / f"{class_name}.java"
            else:
                code_file = payload_dir / f"Main_{uuid.uuid4().hex[:8]}.java"
        elif lang == "python":
            ext = ".py"
            filename = f"code_{uuid.uuid4().hex[:8]}.py"
            code_file = payload_dir / filename
        else:
            # Fallback ONLY when language is not explicitly provided in the request
            if req.source_code and ("#include <iostream>" in req.source_code or "using namespace std" in req.source_code or "std::cin" in req.source_code or "std::cout" in req.source_code):
                ext = ".cpp"
                filename = f"code_{uuid.uuid4().hex[:8]}.cpp"
                code_file = payload_dir / filename
            elif req.source_code and ("class " in req.source_code and ("public static void main" in req.source_code or "import java." in req.source_code or "System.out" in req.source_code)):
                ext = ".java"
                class_match = re.search(r'public\s+class\s+([A-Za-z0-9_]+)', req.source_code)
                if class_match:
                    class_name = class_match.group(1)
                    sub_folder = payload_dir / f"java_{uuid.uuid4().hex[:6]}"
                    sub_folder.mkdir(parents=True, exist_ok=True)
                    code_file = sub_folder / f"{class_name}.java"
                else:
                    code_file = payload_dir / f"Main_{uuid.uuid4().hex[:8]}.java"
            elif req.source_code and ("#include <stdio.h>" in req.source_code or "#include" in req.source_code):
                ext = ".c"
                filename = f"code_{uuid.uuid4().hex[:8]}.c"
                code_file = payload_dir / filename
            else:
                ext = ".py"
                filename = f"code_{uuid.uuid4().hex[:8]}.py"
                code_file = payload_dir / filename

        with open(code_file, "w", encoding="utf-8") as f:
            f.write(req.source_code)
        payload_path = str(code_file.resolve())

        # If custom stdin input is provided, save alongside code file
        if req.custom_input is not None:
            stdin_file = code_file.with_name(f"{code_file.stem}_stdin.txt")
            with open(stdin_file, "w", encoding="utf-8") as f:
                f.write(req.custom_input)

    elif req.command:
        payload_dir = settings.STORAGE_BASE_DIR / "submissions" / current_user.user_id
        payload_dir.mkdir(parents=True, exist_ok=True)
        filename = f"cmd_{uuid.uuid4().hex[:8]}.py"
        script_file = payload_dir / filename
        cmd_text = req.command
        if " -c " in cmd_text:
            cmd_text = cmd_text.split(" -c ", 1)[1].strip(" \"'")
        with open(script_file, "w", encoding="utf-8") as f:
            f.write(cmd_text + "\n")
        payload_path = str(script_file.resolve())

        if req.custom_input is not None:
            stdin_file = script_file.with_name(f"{script_file.stem}_stdin.txt")
            with open(stdin_file, "w", encoding="utf-8") as f:
                f.write(req.custom_input)

    sub = WorkloadSubmission(
        workload_type=req.workload_type,
        problem_id=req.problem_id,
        lab_session_id=req.lab_session_id,
        cpu_milli=req.cpu_milli,
        ram_mib=req.ram_mib,
        vram_mib=req.vram_mib,
        time_limit_s=req.time_limit_s,
        payload_path=payload_path
    )

    try:
        job = system_orchestrator.e2.submit_workload(
            session=db,
            user_id=current_user.user_id,
            submission=sub
        )
        job.client_ip = client_ip
        db.commit()
        # Notify orchestrator of new pending job
        system_orchestrator._admission_event.set()

        return JobSubmitResponse(
            job_id=job.job_id,
            state=job.state,
            need_class=job.need_class,
            submitted_at=ensure_utc(job.submitted_at)
        )
    except Exception as e:
        db.rollback()
        err_msg = str(e)
        if "admission" in err_msg.lower() and "paused" in err_msg.lower():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="System workload admission is temporarily paused for hardware maintenance. Workloads will resume shortly."
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=err_msg
        )

@router.get("", response_model=JobListResponse)
def list_jobs(
    owner: Optional[str] = Query(None),
    state: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Queries jobs with filtering. Students are strictly restricted to their own jobs."""
    query = db.query(Job)

    # Role-based restriction: students only see their own codes submitted for evaluation
    is_student = (current_user.role == UserRole.STUDENT or str(current_user.role) == "student")
    if is_student:
        query = query.filter(Job.user_id == current_user.user_id)
        query = query.filter((Job.problem_id.isnot(None)) | (Job.need_class == 1))
    elif owner and owner != "all":
        if owner == "me":
            query = query.filter(Job.user_id == current_user.user_id)
        else:
            query = query.filter(Job.user_id == owner)

    if state:
        query = query.filter(Job.state == state)

    total = query.count()
    jobs = query.order_by(desc(Job.job_id)).offset(offset).limit(limit).all()

    # Collect latest verdicts
    job_items = []
    for j in jobs:
        latest_attempt = db.query(Attempt).filter(Attempt.job_id == j.job_id).order_by(desc(Attempt.attempt_no)).first()
        verdict = latest_attempt.verdict if latest_attempt else None

        job_items.append(
            JobSummaryItem(
                job_id=j.job_id,
                type_code=j.type_code,
                user_id=j.user_id,
                client_ip=normalize_client_ip(j.client_ip),
                problem_id=j.problem_id,
                lab_session_id=j.lab_session_id,
                state=j.state,
                need_class=j.need_class,
                cpu_milli=j.cpu_milli,
                ram_mib=j.ram_mib,
                vram_mib=j.vram_mib,
                time_limit_s=j.time_limit_s,
                submitted_at=ensure_utc(j.submitted_at),
                verdict=verdict
            )
        )

    return JobListResponse(total=total, jobs=job_items)

@router.get("/{job_id}", response_model=JobDetailResponse)
def get_job_detail(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Returns full history, resource allocations, attempts, and test results for a job"""
    job = db.query(Job).filter(Job.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    is_student = (current_user.role == UserRole.STUDENT or str(current_user.role) == "student")
    if is_student and job.user_id != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this job")

    # Fetch state transition history
    histories = db.query(JobStateHistory).filter(
        JobStateHistory.job_id == job_id
    ).order_by(JobStateHistory.event_id.asc()).all()

    history_items = [
        StateHistoryItem(
            from_state=h.from_state,
            to_state=h.to_state,
            actor=h.actor,
            reason=h.reason,
            at=ensure_utc(h.at)
        )
        for h in histories
    ]

    # Fetch execution attempts and test case results
    attempts = db.query(Attempt).filter(Attempt.job_id == job_id).order_by(Attempt.attempt_no.asc()).all()
    attempt_items = []
    for att in attempts:
        results = db.query(TestResult).filter(TestResult.attempt_id == att.attempt_id).order_by(TestResult.case_no.asc()).all()
        result_items = [
            TestCaseResultItem(
                case_no=r.case_no,
                verdict=r.verdict,
                time_ms=r.time_ms,
                memory_kib=r.memory_kib
            )
            for r in results
        ]
        # Read captured stdout/stderr if available
        stdout_content = None
        stderr_content = None
        if att.stdout_path and os.path.exists(att.stdout_path):
            try:
                with open(att.stdout_path, "r", encoding="utf-8", errors="replace") as f:
                    stdout_content = f.read(32768) # Read up to 32KB
            except Exception:
                pass
        if att.stderr_path and os.path.exists(att.stderr_path):
            try:
                with open(att.stderr_path, "r", encoding="utf-8", errors="replace") as f:
                    stderr_content = f.read(32768)
            except Exception:
                pass

        attempt_items.append(
            AttemptDetailItem(
                attempt_no=att.attempt_no,
                started_at=ensure_utc(att.started_at),
                ended_at=ensure_utc(att.ended_at),
                verdict=att.verdict,
                end_reason=att.end_reason,
                stdout=stdout_content,
                stderr=stderr_content,
                test_results=result_items
            )
        )

    # Read submitted source code and custom input if payload file exists
    source_code_content = None
    custom_input_content = None
    detected_lang = None
    if job.payload_path and os.path.exists(job.payload_path):
        try:
            with open(job.payload_path, "r", encoding="utf-8", errors="replace") as f:
                source_code_content = f.read(131072)
            
            p_suffix = os.path.splitext(job.payload_path)[1].lower()
            if p_suffix == ".py":
                detected_lang = "python"
            elif p_suffix == ".cpp":
                detected_lang = "cpp"
            elif p_suffix == ".c":
                detected_lang = "c"
            elif p_suffix == ".java":
                detected_lang = "java"
            
            stdin_candidate = os.path.splitext(job.payload_path)[0] + "_stdin.txt"
            if os.path.exists(stdin_candidate):
                with open(stdin_candidate, "r", encoding="utf-8", errors="replace") as f:
                    custom_input_content = f.read(32768)
        except Exception:
            pass

    return JobDetailResponse(
        job_id=job.job_id,
        user_id=job.user_id,
        client_ip=normalize_client_ip(job.client_ip),
        type_code=job.type_code,
        lab_session_id=job.lab_session_id,
        state=job.state,
        need_class=job.need_class,
        retry_count=job.retry_count,
        resources={
            "cpu_milli": job.cpu_milli,
            "ram_mib": job.ram_mib,
            "vram_mib": job.vram_mib
        },
        submitted_at=ensure_utc(job.submitted_at),
        history=history_items,
        attempts=attempt_items,
        source_code=source_code_content,
        custom_input=custom_input_content,
        language=detected_lang
    )

@router.post("/{job_id}/cancel")
def cancel_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Cancels a queued or active job"""
    job = db.query(Job).filter(Job.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    is_student = (current_user.role == UserRole.STUDENT or str(current_user.role) == "student")
    if is_student and job.user_id != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    actor = f"user:{current_user.user_id}"

    # If job is already in a terminal state
    if job.state in [JobState.COMPLETED.value, JobState.FAILED.value, JobState.CANCELLED.value, JobState.RELEASED.value]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Job is already in terminal state '{job.state}'"
        )

    if job.state == JobState.QUEUED.value:
        # Cancel from queue
        cancelled = system_orchestrator.e2.cancel_queued_job(db, job_id, actor=actor)
        if cancelled:
            return {"job_id": job_id, "status": "cancelled", "message": "Job removed from queue"}

    elif job.state in [JobState.ADMITTED.value, JobState.ALLOCATED.value, JobState.RUNNING.value]:
        # Stop process in E1
        system_orchestrator.e1_stop.stop_and_confirm(job_id)
        # Release resources in E3
        system_orchestrator.e3.release(db, job_id)
        # Transition state to CANCELLED
        system_orchestrator.e4_state.transition_job_state(
            session=db,
            job_id=job_id,
            to_state=JobState.CANCELLED,
            actor=actor,
            reason="Cancelled by user request"
        )
        return {"job_id": job_id, "status": "cancelled", "message": "Active job stopped and resources released"}

    return {"job_id": job_id, "status": "cancelling", "message": "Cancellation request initiated"}

@router.delete("/{job_id}")
def delete_job(
    job_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Deletes a job and its associated logs/attempts from history"""
    job = db.query(Job).filter(Job.job_id == job_id).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")

    is_student = (current_user.role == UserRole.STUDENT or str(current_user.role) == "student")
    if is_student and job.user_id != current_user.user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    if job.state in [JobState.ADMITTED.value, JobState.ALLOCATED.value, JobState.RUNNING.value]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete an active running job. Please cancel it first."
        )

    # If queued, remove from E2 memory queue
    if job.state == JobState.QUEUED.value:
        try:
            system_orchestrator.e2.cancel_queued_job(db, job_id, actor=f"user:{current_user.user_id}")
        except Exception:
            pass

    # Clean FK-dependent records
    alloc_ids = [a.allocation_id for a in db.query(Allocation).filter(Allocation.job_id == job_id).all()]
    db.query(JobStateHistory).filter(JobStateHistory.job_id == job_id).delete(synchronize_session=False)
    db.query(AllocationAudit).filter(
        (AllocationAudit.job_id == job_id) | 
        (AllocationAudit.allocation_id.in_(alloc_ids))
    ).delete(synchronize_session=False)
    if alloc_ids:
        db.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
    db.query(Allocation).filter(Allocation.job_id == job_id).delete(synchronize_session=False)

    attempts = db.query(Attempt).filter(Attempt.job_id == job_id).all()
    att_ids = [att.attempt_id for att in attempts]
    if att_ids:
        db.query(TestResult).filter(TestResult.attempt_id.in_(att_ids)).delete(synchronize_session=False)
    db.query(Attempt).filter(Attempt.job_id == job_id).delete(synchronize_session=False)

    # Delete payload file if exists
    if job.payload_path and os.path.exists(job.payload_path):
        try:
            os.remove(job.payload_path)
        except Exception:
            pass

    db.delete(job)
    db.commit()

    return {"job_id": job_id, "deleted": True, "message": f"Job #{job_id} deleted successfully"}
