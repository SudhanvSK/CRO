"""
User & Roster Management API Router (Faculty & Admin)
Endpoints:
- GET    /api/users
- POST   /api/users
- DELETE /api/users/{user_id}
"""
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.api.deps import get_db, require_role
from app.engines.e4_monitoring.schemas import SessionUser
from app.engines.e4_monitoring.auth_service import AuthService
from app.models.users import User, JobStateHistory, FacultyStudent
from app.models.jobs import Job
from app.models.resources import Allocation, AllocationItem, AllocationAudit
from app.models.execution import Attempt, TestResult

router = APIRouter(prefix="/users", tags=["Users"])

class CreateUserRequest(BaseModel):
    user_id: str = Field(..., min_length=3, max_length=64, example="01FE24BCS200")
    role: str = Field(..., example="student", description="'student' or 'faculty'")
    full_name: str = Field(..., min_length=2, max_length=128, example="Priya Sharma")
    email: str = Field(..., min_length=3, max_length=128, example="priya@kletech.ac.in")
    password: str = Field(..., min_length=6, example="StudentPassword123")
    faculty_id: Optional[str] = Field(None, max_length=64)
    mobile_number: Optional[str] = Field(None, max_length=20)

class UpdateUserRequest(BaseModel):
    new_user_id: Optional[str] = Field(None, min_length=2, max_length=64)
    full_name: Optional[str] = Field(None, min_length=2, max_length=128)
    email: Optional[str] = Field(None, min_length=3, max_length=128)
    password: Optional[str] = Field(None, min_length=6)
    role: Optional[str] = None
    faculty_id: Optional[str] = Field(None, max_length=64)
    mobile_number: Optional[str] = Field(None, max_length=20)
    avatar_id: Optional[str] = Field(None, max_length=64)

class AssignFacultyRequest(BaseModel):
    faculty_id: Optional[str] = Field(None, max_length=64)
    assigned: Optional[bool] = None

class UserSummary(BaseModel):
    user_id: str
    role: str
    full_name: str
    email: str
    avatar_id: str = "avatar-1"
    mobile_number: Optional[str] = None
    mobile_verified: bool = False
    faculty_id: Optional[str] = None
    faculty_name: Optional[str] = None
    mapped_faculty_ids: List[str] = []
    mapped_faculty_names: List[str] = []
    created_at: datetime
    job_count: int = 0

def _build_user_summary(db: Session, u: User, faculty_names: dict, job_count: int) -> UserSummary:
    links = db.query(FacultyStudent).filter(FacultyStudent.student_id == u.user_id).all()
    m_ids = [lnk.faculty_id for lnk in links]
    if u.faculty_id and u.faculty_id not in m_ids:
        m_ids.append(u.faculty_id)
    m_names = [faculty_names.get(fid, fid) for fid in m_ids]
    primary_fac = u.faculty_id or (m_ids[0] if m_ids else None)
    return UserSummary(
        user_id=u.user_id,
        role=u.role,
        full_name=u.full_name,
        email=u.email,
        avatar_id=getattr(u, "avatar_id", None) or "avatar-1",
        mobile_number=u.mobile_number,
        mobile_verified=bool(u.mobile_verified),
        faculty_id=primary_fac,
        faculty_name=faculty_names.get(primary_fac) if primary_fac else None,
        mapped_faculty_ids=m_ids,
        mapped_faculty_names=m_names,
        created_at=u.created_at,
        job_count=job_count,
    )

@router.get("", response_model=List[UserSummary])
def list_users(
    role: Optional[str] = Query(None, description="Filter by 'student', 'faculty', or 'admin'"),
    mapped_only: bool = Query(False, description="When called by faculty, filter only students mapped to this faculty"),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Lists users. Faculty can list students; Admin can list all users or filter by role."""
    query = db.query(User)
    if current_user.role == "faculty":
        query = query.filter(User.role == "student")
        if mapped_only:
            mapped_sids = [
                r.student_id for r in db.query(FacultyStudent).filter(FacultyStudent.faculty_id == current_user.user_id).all()
            ]
            query = query.filter((User.faculty_id == current_user.user_id) | (User.user_id.in_(mapped_sids)))
    elif role:
        query = query.filter(User.role == role.lower().strip())

    users = query.order_by(User.role.asc(), User.user_id.asc()).all()

    faculty_names = {
        u.user_id: u.full_name
        for u in db.query(User).filter(User.role == "faculty").all()
    }

    job_counts = dict(
        db.query(Job.user_id, func.count(Job.job_id))
        .group_by(Job.user_id)
        .all()
    )

    return [_build_user_summary(db, u, faculty_names, job_counts.get(u.user_id, 0)) for u in users]

@router.post("", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user(
    req: CreateUserRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """
    Creates a new user.
    - Faculty: Can add new students ('student').
    - Admin: Can add both students ('student') and faculty ('faculty').
    """
    target_role = req.role.lower().strip()
    if target_role not in ["student", "faculty"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Role must be either 'student' or 'faculty'"
        )

    if current_user.role == "faculty" and target_role != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty members are only authorized to add students to the roster"
        )

    existing = db.query(User).filter(User.user_id == req.user_id).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"User with ID '{req.user_id}' already exists"
        )

    resolved_faculty_id = req.faculty_id.strip() if req.faculty_id else None
    if target_role == "student" and current_user.role == "faculty" and not resolved_faculty_id:
        resolved_faculty_id = current_user.user_id

    uid_clean = req.user_id.strip().upper() if target_role == "student" else req.user_id.strip()
    if db.query(User).filter(func.lower(User.user_id) == uid_clean.lower()).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"User with ID '{uid_clean}' already exists"
        )

    new_user = User(
        user_id=uid_clean,
        role=target_role,
        full_name=req.full_name.strip(),
        email=req.email.strip().lower(),
        mobile_number=req.mobile_number.strip() if req.mobile_number else None,
        mobile_verified=bool(req.mobile_number),
        faculty_id=resolved_faculty_id if target_role == "student" else None,
        password_hash=AuthService.hash_password(req.password)
    )
    db.add(new_user)
    db.flush()
    if target_role == "student" and resolved_faculty_id:
        db.add(FacultyStudent(faculty_id=resolved_faculty_id, student_id=new_user.user_id))
    db.commit()
    db.refresh(new_user)

    faculty_names = {u.user_id: u.full_name for u in db.query(User).filter(User.role == "faculty").all()}
    return _build_user_summary(db, new_user, faculty_names, 0)

@router.delete("/{user_id}")
def delete_user(
    user_id: str,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """
    Deletes a user from the system.
    - Admin can delete any user except 'admin'.
    - Faculty can delete students.
    """
    if user_id.lower() == "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="System Administrator account cannot be deleted"
        )

    target = db.query(User).filter(User.user_id == user_id).first()
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User '{user_id}' not found"
        )

    if current_user.role == "faculty" and target.role != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Faculty can only remove student accounts"
        )

    # Check for active running or queued jobs
    active_jobs = db.query(Job).filter(
        Job.user_id == user_id,
        Job.state.in_(["queued", "admitted", "allocated", "running"])
    ).count()

    if active_jobs > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"User '{user_id}' has {active_jobs} active or queued jobs. Cancel or complete them first."
        )

    # Clean up user's jobs in FK-safe order
    user_jobs = db.query(Job).filter(Job.user_id == user_id).all()
    job_ids = [j.job_id for j in user_jobs]

    if job_ids:
        alloc_ids = [a.allocation_id for a in db.query(Allocation).filter(Allocation.job_id.in_(job_ids)).all()]
        db.query(JobStateHistory).filter(JobStateHistory.job_id.in_(job_ids)).delete(synchronize_session=False)
        db.query(AllocationAudit).filter(
            (AllocationAudit.job_id.in_(job_ids)) | 
            (AllocationAudit.allocation_id.in_(alloc_ids))
        ).delete(synchronize_session=False)
        if alloc_ids:
            db.query(AllocationItem).filter(AllocationItem.allocation_id.in_(alloc_ids)).delete(synchronize_session=False)
        db.query(Allocation).filter(Allocation.job_id.in_(job_ids)).delete(synchronize_session=False)

        # Attempts & Test results
        attempts = db.query(Attempt).filter(Attempt.job_id.in_(job_ids)).all()
        att_ids = [att.attempt_id for att in attempts]
        if att_ids:
            db.query(TestResult).filter(TestResult.attempt_id.in_(att_ids)).delete(synchronize_session=False)
        db.query(Attempt).filter(Attempt.job_id.in_(job_ids)).delete(synchronize_session=False)
        db.query(Job).filter(Job.job_id.in_(job_ids)).delete(synchronize_session=False)

    db.query(FacultyStudent).filter(
        (FacultyStudent.student_id == user_id) | (FacultyStudent.faculty_id == user_id)
    ).delete(synchronize_session=False)
    db.delete(target)
    db.commit()

    return {
        "deleted": True,
        "user_id": user_id,
        "message": f"User '{user_id}' ({target.full_name}) successfully removed"
    }

@router.put("/{user_id}", response_model=UserSummary)
def update_user(
    user_id: str,
    req: UpdateUserRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """
    Updates a user record (full name, email, password, and optionally role for admin).
    - Faculty: Can update students.
    - Admin: Can update any user.
    """
    target = db.query(User).filter(User.user_id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"User '{user_id}' not found")

    if current_user.role == "faculty" and target.role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Faculty can only edit student records")

    if req.full_name is not None:
        target.full_name = req.full_name.strip()
    if req.email is not None:
        new_email = req.email.strip().lower()
        existing_email = db.query(User).filter(User.email == new_email, User.user_id != user_id).first()
        if existing_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Email '{new_email}' is already in use")
        target.email = new_email
    if req.mobile_number is not None:
        target.mobile_number = req.mobile_number.strip() or None
    if req.faculty_id is not None and target.role == "student":
        target.faculty_id = req.faculty_id.strip() or None
    if req.avatar_id is not None:
        target.avatar_id = req.avatar_id
    if req.password is not None and req.password.strip():
        target.password_hash = AuthService.hash_password(req.password.strip())
    if req.role is not None and current_user.role == "admin" and user_id != "admin":
        if req.role in ["student", "faculty", "admin"]:
            target.role = req.role

    if req.new_user_id is not None:
        requested_new_id = req.new_user_id.strip()
        if requested_new_id and requested_new_id != user_id:
            if current_user.role != "admin":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only Admin can change a Student USN or Faculty ID",
                )
            if user_id == "admin":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="The root admin ID cannot be renamed",
                )
            if len(requested_new_id) < 2 or " " in requested_new_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="User ID / USN must be at least 2 characters with no spaces",
                )
            from sqlalchemy import func
            from app.models.jobs import LabSession, LabSessionStudent, StudentEvaluation
            from app.models.execution import Problem
            from app.models.users import LoginSession

            collision = db.query(User).filter(func.lower(User.user_id) == requested_new_id.lower()).first()
            if collision:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"User ID '{requested_new_id}' is already in use",
                )

            final_email = target.email
            target.email = f"__renaming_{user_id}_{id(target)}@local"
            db.flush()

            renamed_user = User(
                user_id=requested_new_id,
                role=target.role,
                full_name=target.full_name,
                email=final_email,
                mobile_number=target.mobile_number,
                faculty_id=target.faculty_id,
                avatar_id=target.avatar_id,
                password_hash=target.password_hash,
                created_at=target.created_at,
            )
            db.add(renamed_user)
            db.flush()

            db.query(User).filter(User.faculty_id == user_id).update({"faculty_id": requested_new_id}, synchronize_session=False)
            db.query(FacultyStudent).filter(FacultyStudent.faculty_id == user_id).update({"faculty_id": requested_new_id}, synchronize_session=False)
            db.query(FacultyStudent).filter(FacultyStudent.student_id == user_id).update({"student_id": requested_new_id}, synchronize_session=False)
            db.query(LoginSession).filter(LoginSession.user_id == user_id).update({"user_id": requested_new_id}, synchronize_session=False)
            db.query(LabSession).filter(LabSession.faculty_id == user_id).update({"faculty_id": requested_new_id}, synchronize_session=False)
            db.query(LabSessionStudent).filter(LabSessionStudent.student_id == user_id).update({"student_id": requested_new_id}, synchronize_session=False)
            db.query(StudentEvaluation).filter(StudentEvaluation.student_id == user_id).update({"student_id": requested_new_id}, synchronize_session=False)
            db.query(Problem).filter(Problem.created_by == user_id).update({"created_by": requested_new_id}, synchronize_session=False)
            db.query(Job).filter(Job.user_id == user_id).update({"user_id": requested_new_id}, synchronize_session=False)
            db.flush()

            db.delete(target)
            target = renamed_user
            user_id = requested_new_id

    db.commit()
    db.refresh(target)

    faculty_names = {u.user_id: u.full_name for u in db.query(User).filter(User.role == "faculty").all()}
    job_count = db.query(Job).filter(Job.user_id == user_id).count()
    return _build_user_summary(db, target, faculty_names, job_count)


@router.put("/{user_id}/assign-faculty", response_model=UserSummary)
def assign_student_faculty(
    user_id: str,
    req: AssignFacultyRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Adds or removes a faculty-student mapping in many-to-many faculty_students without disturbing other faculty links."""
    target = db.query(User).filter(User.user_id == user_id, User.role == "student").first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Student '{user_id}' not found")

    if current_user.role == "faculty":
        fac_id = current_user.user_id
        should_assign = req.assigned if req.assigned is not None else (req.faculty_id == current_user.user_id)
    else:
        fac_id = req.faculty_id.strip() if req.faculty_id else None
        should_assign = req.assigned if req.assigned is not None else bool(fac_id)
        if should_assign and fac_id:
            fac = db.query(User).filter(User.user_id == fac_id, User.role == "faculty").first()
            if not fac:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Faculty '{fac_id}' not found")

    if fac_id:
        existing_link = db.query(FacultyStudent).filter(
            FacultyStudent.faculty_id == fac_id,
            FacultyStudent.student_id == target.user_id,
        ).first()
        if should_assign:
            if not existing_link:
                db.add(FacultyStudent(faculty_id=fac_id, student_id=target.user_id))
            if not target.faculty_id:
                target.faculty_id = fac_id
        else:
            if existing_link:
                db.delete(existing_link)
            if target.faculty_id == fac_id:
                remaining = db.query(FacultyStudent).filter(
                    FacultyStudent.student_id == target.user_id,
                    FacultyStudent.faculty_id != fac_id,
                ).first()
                target.faculty_id = remaining.faculty_id if remaining else None

    db.commit()
    db.refresh(target)

    faculty_names = {u.user_id: u.full_name for u in db.query(User).filter(User.role == "faculty").all()}
    job_count = db.query(Job).filter(Job.user_id == user_id).count()
    return _build_user_summary(db, target, faculty_names, job_count)
