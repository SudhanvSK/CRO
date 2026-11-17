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
from app.models.users import User, JobStateHistory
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

class UpdateUserRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=128)
    email: Optional[str] = Field(None, min_length=3, max_length=128)
    password: Optional[str] = Field(None, min_length=6)
    role: Optional[str] = None

class UserSummary(BaseModel):
    user_id: str
    role: str
    full_name: str
    email: str
    created_at: datetime
    job_count: int = 0

@router.get("", response_model=List[UserSummary])
def list_users(
    role: Optional[str] = Query(None, description="Filter by 'student', 'faculty', or 'admin'"),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Lists users. Faculty can list students; Admin can list all users or filter by role."""
    query = db.query(User)
    if current_user.role == "faculty":
        # Faculty can only view students
        query = query.filter(User.role == "student")
    elif role:
        query = query.filter(User.role == role.lower().strip())

    users = query.order_by(User.role.asc(), User.user_id.asc()).all()

    # Compute job counts per user
    job_counts = dict(
        db.query(Job.user_id, func.count(Job.job_id))
        .group_by(Job.user_id)
        .all()
    )

    return [
        UserSummary(
            user_id=u.user_id,
            role=u.role,
            full_name=u.full_name,
            email=u.email,
            created_at=u.created_at,
            job_count=job_counts.get(u.user_id, 0)
        )
        for u in users
    ]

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

    new_user = User(
        user_id=req.user_id.strip(),
        role=target_role,
        full_name=req.full_name.strip(),
        email=req.email.strip().lower(),
        password_hash=AuthService.hash_password(req.password)
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return UserSummary(
        user_id=new_user.user_id,
        role=new_user.role,
        full_name=new_user.full_name,
        email=new_user.email,
        created_at=new_user.created_at,
        job_count=0
    )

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
        target.email = req.email.strip().lower()
    if req.password is not None and req.password.strip():
        target.password_hash = AuthService.hash_password(req.password.strip())
    if req.role is not None and current_user.role == "admin" and user_id != "admin":
        if req.role in ["student", "faculty", "admin"]:
            target.role = req.role

    db.commit()
    db.refresh(target)

    job_count = db.query(Job).filter(Job.user_id == user_id).count()
    return UserSummary(
        user_id=target.user_id,
        role=target.role,
        full_name=target.full_name,
        email=target.email,
        created_at=target.created_at,
        job_count=job_count
    )
