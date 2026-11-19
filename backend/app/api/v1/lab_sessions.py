"""
Lab & Exam Session API Router (E2)
Endpoints:
- GET  /api/lab-sessions
- GET  /api/lab-sessions/{id}
- POST /api/lab-sessions
"""
from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_role
from app.engines.e4_monitoring.schemas import SessionUser
from app.models.jobs import LabSession

router = APIRouter(prefix="/lab-sessions", tags=["Lab Sessions"])

class CreateLabSessionRequest(BaseModel):
    title: str = Field(..., max_length=128, example="Data Structures Practical Exam")
    kind: str = Field(..., example="exam", description="'exam' (need_class 1) or 'lab' (need_class 2)")
    opens_at: datetime
    closes_at: datetime
    cpu_milli: int = Field(default=2000, ge=500, le=32000, description="CPU millicores to reserve/allocate for session")
    ram_mib: int = Field(default=2048, ge=256, le=65536, description="RAM MiB to reserve/allocate for session")

class UpdateLabSessionRequest(BaseModel):
    title: Optional[str] = Field(None, max_length=128)
    kind: Optional[str] = None
    opens_at: Optional[datetime] = None
    closes_at: Optional[datetime] = None
    cpu_milli: Optional[int] = None
    ram_mib: Optional[int] = None

class LabSessionItem(BaseModel):
    lab_session_id: int
    faculty_id: str
    title: str
    kind: str
    opens_at: datetime
    closes_at: datetime
    is_active: bool
    cpu_milli: int = 2000
    ram_mib: int = 2048

@router.get("", response_model=List[LabSessionItem])
def list_lab_sessions(db: Session = Depends(get_db)):
    """Lists scheduled lab and exam sessions"""
    sessions = db.query(LabSession).order_by(LabSession.opens_at.desc()).all()
    from datetime import timezone
    now = datetime.now(timezone.utc)

    items = []
    for s in sessions:
        # Check active window
        s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
        s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
        active = (s_open <= now <= s_close)

        items.append(
            LabSessionItem(
                lab_session_id=s.lab_session_id,
                faculty_id=s.faculty_id,
                title=s.title,
                kind=s.kind,
                opens_at=s_open,
                closes_at=s_close,
                is_active=active,
                cpu_milli=getattr(s, 'cpu_milli', 2000) or 2000,
                ram_mib=getattr(s, 'ram_mib', 2048) or 2048
            )
        )
    return items

@router.get("/{session_id}", response_model=LabSessionItem)
def get_lab_session(session_id: int, db: Session = Depends(get_db)):
    """Retrieves specific lab session detail"""
    s = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    from datetime import timezone
    now = datetime.now(timezone.utc)
    s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
    s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
    active = (s_open <= now <= s_close)

    return LabSessionItem(
        lab_session_id=s.lab_session_id,
        faculty_id=s.faculty_id,
        title=s.title,
        kind=s.kind,
        opens_at=s_open,
        closes_at=s_close,
        is_active=active,
        cpu_milli=getattr(s, 'cpu_milli', 2000) or 2000,
        ram_mib=getattr(s, 'ram_mib', 2048) or 2048
    )

@router.post("", response_model=LabSessionItem, status_code=status.HTTP_201_CREATED)
def create_lab_session(
    req: CreateLabSessionRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Schedules a new lab or exam session"""
    if req.kind not in ["exam", "lab"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Kind must be 'exam' or 'lab'")
    if req.closes_at <= req.opens_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, 
            detail="Session end time must be strictly after start time."
        )

    try:
        session = LabSession(
            faculty_id=current_user.user_id,
            title=req.title.strip(),
            kind=req.kind,
            opens_at=req.opens_at,
            closes_at=req.closes_at,
            cpu_milli=req.cpu_milli,
            ram_mib=req.ram_mib
        )
        db.add(session)
        db.commit()
        db.refresh(session)
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to create lab session: {str(e)}"
        )

    from datetime import timezone
    now = datetime.now(timezone.utc)
    s_open = session.opens_at.replace(tzinfo=timezone.utc) if session.opens_at.tzinfo is None else session.opens_at
    s_close = session.closes_at.replace(tzinfo=timezone.utc) if session.closes_at.tzinfo is None else session.closes_at
    active = (s_open <= now <= s_close)

    return LabSessionItem(
        lab_session_id=session.lab_session_id,
        faculty_id=session.faculty_id,
        title=session.title,
        kind=session.kind,
        opens_at=s_open,
        closes_at=s_close,
        is_active=active,
        cpu_milli=getattr(session, 'cpu_milli', 2000) or 2000,
        ram_mib=getattr(session, 'ram_mib', 2048) or 2048
    )

@router.put("/{session_id}", response_model=LabSessionItem)
def update_lab_session(
    session_id: int,
    req: UpdateLabSessionRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Updates an existing lab or exam session schedule"""
    s = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    if req.title is not None:
        s.title = req.title.strip()
    if req.kind is not None and req.kind in ["exam", "lab"]:
        s.kind = req.kind
    if req.opens_at is not None:
        s.opens_at = req.opens_at
    if req.closes_at is not None:
        s.closes_at = req.closes_at
    if req.cpu_milli is not None:
        s.cpu_milli = req.cpu_milli
    if req.ram_mib is not None:
        s.ram_mib = req.ram_mib

    if s.closes_at <= s.opens_at:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session end time must be strictly after start time."
        )

    try:
        db.commit()
        db.refresh(s)
    except Exception as e:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to update session schedule: {str(e)}"
        )

    from datetime import timezone
    now = datetime.now(timezone.utc)
    s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
    s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
    active = (s_open <= now <= s_close)

    return LabSessionItem(
        lab_session_id=s.lab_session_id,
        faculty_id=s.faculty_id,
        title=s.title,
        kind=s.kind,
        opens_at=s_open,
        closes_at=s_close,
        is_active=active,
        cpu_milli=getattr(s, 'cpu_milli', 2000) or 2000,
        ram_mib=getattr(s, 'ram_mib', 2048) or 2048
    )

@router.delete("/{session_id}")
def delete_lab_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["faculty", "admin"]))
):
    """Deletes a scheduled lab session"""
    s = db.query(LabSession).filter(LabSession.lab_session_id == session_id).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Lab session {session_id} not found")

    db.delete(s)
    db.commit()
    return {"message": f"Lab session #{session_id} deleted successfully", "deleted": True}
