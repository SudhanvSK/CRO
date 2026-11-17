"""
Problem Management API Router (E1)
Endpoints:
- GET  /api/problems
- GET  /api/problems/{id}
- POST /api/problems
"""
import os
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.api.deps import get_db, get_current_user, require_role
from app.engines.e4_monitoring.schemas import SessionUser
from app.models.execution import Problem, TestCase

router = APIRouter(prefix="/problems", tags=["Problems"])

class TestCaseInput(BaseModel):
    case_no: int
    input_text: str
    expected_output: str
    is_sample: bool = False

class UpdateProblemRequest(BaseModel):
    title: Optional[str] = Field(None, max_length=128)
    description: Optional[str] = None
    time_limit_ms: Optional[int] = Field(None, ge=100, le=30000)
    memory_limit_mib: Optional[int] = Field(None, ge=16, le=4096)

class UpdateTestCaseRequest(BaseModel):
    input_text: Optional[str] = None
    expected_output: Optional[str] = None
    is_sample: Optional[bool] = None

class CreateProblemRequest(BaseModel):
    title: str = Field(..., max_length=128, example="Fibonacci Number")
    description: str = Field(..., example="Given an integer n, calculate the n-th Fibonacci number.")
    time_limit_ms: int = Field(2000, ge=100, le=30000, example=2000)
    memory_limit_mib: int = Field(256, ge=16, le=4096, example=256)
    test_cases: List[TestCaseInput] = []

class ProblemSummary(BaseModel):
    problem_id: int
    created_by: str
    title: str
    description: str
    time_limit_ms: int
    memory_limit_mib: int
    created_at: datetime

class TestCaseView(BaseModel):
    case_no: int
    is_sample: bool
    sample_input: Optional[str] = None
    sample_output: Optional[str] = None

class ProblemDetail(BaseModel):
    problem_id: int
    created_by: str
    title: str
    description: str
    time_limit_ms: int
    memory_limit_mib: int
    created_at: datetime
    test_cases: List[TestCaseView]

@router.get("", response_model=List[ProblemSummary])
def list_problems(db: Session = Depends(get_db)):
    """Lists all available code evaluation problems"""
    problems = db.query(Problem).order_by(Problem.problem_id.asc()).all()
    return [
        ProblemSummary(
            problem_id=p.problem_id,
            created_by=p.created_by,
            title=p.title,
            description=p.description,
            time_limit_ms=p.time_limit_ms,
            memory_limit_mib=p.memory_limit_mib,
            created_at=p.created_at
        )
        for p in problems
    ]

@router.get("/{problem_id}", response_model=ProblemDetail)
def get_problem(problem_id: int, db: Session = Depends(get_db)):
    """Retrieves problem description and public sample test cases"""
    p = db.query(Problem).filter(Problem.problem_id == problem_id).first()
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {problem_id} not found")

    tcs = db.query(TestCase).filter(TestCase.problem_id == problem_id).order_by(TestCase.case_no.asc()).all()
    tc_views = []
    for tc in tcs:
        sample_in = None
        sample_out = None
        if tc.is_sample:
            try:
                if os.path.exists(tc.input_path):
                    with open(tc.input_path, "r", encoding="utf-8") as f:
                        sample_in = f.read()
                if os.path.exists(tc.expected_path):
                    with open(tc.expected_path, "r", encoding="utf-8") as f:
                        sample_out = f.read()
            except Exception:
                pass
        tc_views.append(
            TestCaseView(
                case_no=tc.case_no,
                is_sample=tc.is_sample,
                sample_input=sample_in,
                sample_output=sample_out
            )
        )

    return ProblemDetail(
        problem_id=p.problem_id,
        created_by=p.created_by,
        title=p.title,
        description=p.description,
        time_limit_ms=p.time_limit_ms,
        memory_limit_mib=p.memory_limit_mib,
        created_at=p.created_at,
        test_cases=tc_views
    )

@router.post("", response_model=ProblemSummary, status_code=status.HTTP_201_CREATED)
def create_problem(
    req: CreateProblemRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Creates a new code evaluation problem and stages its test cases on disk"""
    problem = Problem(
        created_by=current_user.user_id,
        title=req.title,
        description=req.description,
        time_limit_ms=req.time_limit_ms,
        memory_limit_mib=req.memory_limit_mib
    )
    db.add(problem)
    db.flush()

    prob_id = problem.problem_id
    base_dir = settings.STORAGE_BASE_DIR / "problems" / str(prob_id)
    base_dir.mkdir(parents=True, exist_ok=True)

    tc_objects = []
    for tc in req.test_cases:
        in_path = base_dir / f"case{tc.case_no}_in.txt"
        out_path = base_dir / f"case{tc.case_no}_out.txt"
        with open(in_path, "w", encoding="utf-8") as f:
            f.write(tc.input_text)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(tc.expected_output)

        tc_objects.append(
            TestCase(
                problem_id=prob_id,
                case_no=tc.case_no,
                input_path=str(in_path.resolve()),
                expected_path=str(out_path.resolve()),
                is_sample=tc.is_sample
            )
        )

    if tc_objects:
        db.add_all(tc_objects)

    db.commit()
    db.refresh(problem)

    return ProblemSummary(
        problem_id=problem.problem_id,
        created_by=problem.created_by,
        title=problem.title,
        description=problem.description,
        time_limit_ms=problem.time_limit_ms,
        memory_limit_mib=problem.memory_limit_mib,
        created_at=problem.created_at
    )

class FullTestCaseDetail(BaseModel):
    case_no: int
    is_sample: bool
    input_text: str
    expected_output: str

@router.get("/{problem_id}/test_cases", response_model=List[FullTestCaseDetail])
def list_problem_test_cases(
    problem_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Retrieves all test cases (both sample and hidden) for a problem (Faculty / Admin only)"""
    p = db.query(Problem).filter(Problem.problem_id == problem_id).first()
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {problem_id} not found")

    tcs = db.query(TestCase).filter(TestCase.problem_id == problem_id).order_by(TestCase.case_no.asc()).all()
    results = []
    for tc in tcs:
        in_content = ""
        out_content = ""
        try:
            if os.path.exists(tc.input_path):
                with open(tc.input_path, "r", encoding="utf-8") as f:
                    in_content = f.read()
            if os.path.exists(tc.expected_path):
                with open(tc.expected_path, "r", encoding="utf-8") as f:
                    out_content = f.read()
        except Exception:
            pass

        results.append(
            FullTestCaseDetail(
                case_no=tc.case_no,
                is_sample=tc.is_sample,
                input_text=in_content,
                expected_output=out_content
            )
        )
    return results

@router.post("/{problem_id}/test_cases", status_code=status.HTTP_201_CREATED)
def add_test_case(
    problem_id: int,
    req: TestCaseInput,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Adds a new test case to an existing problem"""
    p = db.query(Problem).filter(Problem.problem_id == problem_id).first()
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {problem_id} not found")

    # Check case_no uniqueness for this problem
    existing_tc = db.query(TestCase).filter(TestCase.problem_id == problem_id, TestCase.case_no == req.case_no).first()
    if existing_tc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Test case #{req.case_no} already exists for Problem {problem_id}")

    base_dir = settings.STORAGE_BASE_DIR / "problems" / str(problem_id)
    base_dir.mkdir(parents=True, exist_ok=True)

    in_path = base_dir / f"case{req.case_no}_in.txt"
    out_path = base_dir / f"case{req.case_no}_out.txt"
    with open(in_path, "w", encoding="utf-8") as f:
        f.write(req.input_text)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(req.expected_output)

    tc = TestCase(
        problem_id=problem_id,
        case_no=req.case_no,
        input_path=str(in_path.resolve()),
        expected_path=str(out_path.resolve()),
        is_sample=req.is_sample
    )
    db.add(tc)
    db.commit()

    return {"message": f"Test case #{req.case_no} added to Problem {problem_id}", "case_no": req.case_no}

@router.delete("/{problem_id}/test_cases/{case_no}")
def delete_test_case(
    problem_id: int,
    case_no: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Deletes a test case from a problem"""
    tc = db.query(TestCase).filter(TestCase.problem_id == problem_id, TestCase.case_no == case_no).first()
    if not tc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Test case #{case_no} not found for Problem {problem_id}")

    try:
        if os.path.exists(tc.input_path):
            os.remove(tc.input_path)
        if os.path.exists(tc.expected_path):
            os.remove(tc.expected_path)
    except Exception:
        pass

    db.delete(tc)
    db.commit()
    return {"message": f"Test case #{case_no} removed from Problem {problem_id}"}

@router.delete("/{problem_id}")
def delete_problem(
    problem_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Deletes a problem and its test cases (Faculty / Admin only)"""
    p = db.query(Problem).filter(Problem.problem_id == problem_id).first()
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {problem_id} not found")

    # Delete test cases
    tcs = db.query(TestCase).filter(TestCase.problem_id == problem_id).all()
    for tc in tcs:
        try:
            if os.path.exists(tc.input_path):
                os.remove(tc.input_path)
            if os.path.exists(tc.expected_path):
                os.remove(tc.expected_path)
        except Exception:
            pass
        db.delete(tc)

    db.delete(p)
    db.commit()

    return {"message": f"Problem #{problem_id} ({p.title}) and its test cases were deleted", "deleted": True}

@router.put("/{problem_id}", response_model=ProblemSummary)
def update_problem(
    problem_id: int,
    req: UpdateProblemRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Updates problem title, description, time limit, and memory limit"""
    p = db.query(Problem).filter(Problem.problem_id == problem_id).first()
    if not p:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {problem_id} not found")

    if req.title is not None:
        p.title = req.title.strip()
    if req.description is not None:
        p.description = req.description.strip()
    if req.time_limit_ms is not None:
        p.time_limit_ms = req.time_limit_ms
    if req.memory_limit_mib is not None:
        p.memory_limit_mib = req.memory_limit_mib

    db.commit()
    db.refresh(p)
    return ProblemSummary(
        problem_id=p.problem_id,
        created_by=p.created_by,
        title=p.title,
        description=p.description,
        time_limit_ms=p.time_limit_ms,
        memory_limit_mib=p.memory_limit_mib,
        created_at=p.created_at
    )

@router.put("/{problem_id}/test_cases/{case_no}")
def update_test_case(
    problem_id: int,
    case_no: int,
    req: UpdateTestCaseRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Updates an existing test case's input, expected output, and sample flag"""
    tc = db.query(TestCase).filter(TestCase.problem_id == problem_id, TestCase.case_no == case_no).first()
    if not tc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Test case #{case_no} not found for Problem {problem_id}")

    base_dir = settings.STORAGE_BASE_DIR / "problems" / str(problem_id)
    base_dir.mkdir(parents=True, exist_ok=True)

    if req.input_text is not None:
        in_path = base_dir / f"case{case_no}_in.txt"
        with open(in_path, "w", encoding="utf-8") as f:
            f.write(req.input_text)
        tc.input_path = str(in_path.resolve())

    if req.expected_output is not None:
        out_path = base_dir / f"case{case_no}_out.txt"
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(req.expected_output)
        tc.expected_path = str(out_path.resolve())

    if req.is_sample is not None:
        tc.is_sample = req.is_sample

    db.commit()
    return {"message": f"Test case #{case_no} for Problem {problem_id} updated successfully"}
