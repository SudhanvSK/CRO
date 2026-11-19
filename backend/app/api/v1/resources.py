"""
Resource Allocation Telemetry Router (E3)
Endpoints:
- GET /api/resources
"""
from typing import List, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.resources import Resource

router = APIRouter(prefix="/resources", tags=["Resources"])

class ResourceItem(BaseModel):
    resource_id: int
    kind: str
    gpu_index: Optional[int] = None
    total: int
    reserved: int
    allocated: int
    free: int

class ActiveSessionAllocation(BaseModel):
    lab_session_id: int
    title: str
    kind: str
    cpu_milli: int
    ram_mib: int

class ResourcesResponse(BaseModel):
    resources: List[ResourceItem]
    active_lab_sessions: List[ActiveSessionAllocation] = []
    session_allocated_cpu: int = 0
    session_allocated_ram: int = 0

@router.get("", response_model=ResourcesResponse)
def get_resources(db: Session = Depends(get_db)):
    """Returns authoritative resource pool status and allocations, factoring in active lab session allocations"""
    from datetime import datetime, timezone
    from app.models.jobs import LabSession
    now = datetime.now(timezone.utc)

    # Check for active scheduled lab sessions
    all_sessions = db.query(LabSession).all()
    active_sessions: List[ActiveSessionAllocation] = []
    session_cpu = 0
    session_ram = 0

    for s in all_sessions:
        s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
        s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
        if s_open <= now <= s_close:
            c = getattr(s, "cpu_milli", 2000) or 2000
            m = getattr(s, "ram_mib", 2048) or 2048
            session_cpu += c
            session_ram += m
            active_sessions.append(
                ActiveSessionAllocation(
                    lab_session_id=s.lab_session_id,
                    title=s.title,
                    kind=s.kind,
                    cpu_milli=c,
                    ram_mib=m
                )
            )

    rows = db.query(Resource).order_by(Resource.resource_id.asc()).all()
    items = []
    for r in rows:
        allocated = r.allocated
        if r.kind == "cpu":
            allocated += session_cpu
        elif r.kind == "ram":
            allocated += session_ram

        effective_alloc = min(allocated, max(0, r.total - r.reserved))
        free = max(0, r.total - r.reserved - effective_alloc)

        items.append(
            ResourceItem(
                resource_id=r.resource_id,
                kind=r.kind,
                gpu_index=r.gpu_index,
                total=r.total,
                reserved=r.reserved,
                allocated=effective_alloc,
                free=free
            )
        )

    return ResourcesResponse(
        resources=items,
        active_lab_sessions=active_sessions,
        session_allocated_cpu=session_cpu,
        session_allocated_ram=session_ram
    )
