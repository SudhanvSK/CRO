"""
Resource Allocation Telemetry Router (E3)
Endpoints:
- GET /api/resources
"""
from typing import List, Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import func, and_

from app.api.deps import get_db
from app.models.resources import Resource, Allocation
from app.models.jobs import LabSession, Job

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
    vram_mib: int = 0
    used_cpu_milli: int = 0
    used_ram_mib: int = 0
    used_vram_mib: int = 0
    free_cpu_milli: int = 0
    free_ram_mib: int = 0
    free_vram_mib: int = 0
    queued_jobs: int = 0

class ResourcesResponse(BaseModel):
    resources: List[ResourceItem]
    active_lab_sessions: List[ActiveSessionAllocation] = []
    session_allocated_cpu: int = 0
    session_allocated_ram: int = 0
    session_allocated_vram: int = 0

@router.get("", response_model=ResourcesResponse)
def get_resources(db: Session = Depends(get_db)):
    """
    Returns authoritative resource pool status and per-session slice telemetry.
    Avoids double-counting: jobs running inside an active session consume ONLY from that session's reserved budget.
    """
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)

    all_sessions = db.query(LabSession).all()
    active_sessions: List[ActiveSessionAllocation] = []
    session_cpu_reserved_total = 0
    session_ram_reserved_total = 0
    session_vram_reserved_total = 0
    session_used_cpu_sum = 0
    session_used_ram_sum = 0
    session_used_vram_sum = 0

    for s in all_sessions:
        s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
        s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
        if s_open <= now <= s_close:
            c = int(getattr(s, "cpu_milli", 2000) or 2000)
            m = int(getattr(s, "ram_mib", 2048) or 2048)
            v = int(getattr(s, "vram_mib", 0) or 0)

            # Usage consumed strictly by currently running/open allocations belonging to THIS session
            usage_row = db.query(
                func.coalesce(func.sum(Job.cpu_milli), 0),
                func.coalesce(func.sum(Job.ram_mib), 0),
                func.coalesce(func.sum(Job.vram_mib), 0),
            ).join(
                Allocation, Allocation.job_id == Job.job_id
            ).filter(
                and_(
                    Job.lab_session_id == s.lab_session_id,
                    Allocation.status == "open",
                )
            ).first()
            used_c = int(usage_row[0] or 0) if usage_row else 0
            used_m = int(usage_row[1] or 0) if usage_row else 0
            used_v = int(usage_row[2] or 0) if usage_row else 0

            queued_cnt = db.query(func.count(Job.job_id)).filter(
                and_(
                    Job.lab_session_id == s.lab_session_id,
                    Job.state == "queued",
                )
            ).scalar() or 0

            session_cpu_reserved_total += max(c, used_c)
            session_ram_reserved_total += max(m, used_m)
            session_vram_reserved_total += max(v, used_v)
            session_used_cpu_sum += used_c
            session_used_ram_sum += used_m
            session_used_vram_sum += used_v

            active_sessions.append(
                ActiveSessionAllocation(
                    lab_session_id=s.lab_session_id,
                    title=s.title,
                    kind=s.kind,
                    cpu_milli=c,
                    ram_mib=m,
                    vram_mib=v,
                    used_cpu_milli=used_c,
                    used_ram_mib=used_m,
                    used_vram_mib=used_v,
                    free_cpu_milli=max(0, c - used_c),
                    free_ram_mib=max(0, m - used_m),
                    free_vram_mib=max(0, v - used_v),
                    queued_jobs=int(queued_cnt),
                )
            )

    import os
    from app.core.hardware import hardware_detector
    hide_gpus = (
        os.getenv("CAPACITY_MODE", "real_hardware").lower() == "real_hardware"
        and len(hardware_detector.get_hardware_info().gpus) == 0
    )

    rows = db.query(Resource).order_by(Resource.resource_id.asc()).all()
    items = []
    for r in rows:
        if hide_gpus and r.kind == "vram":
            continue
        # Non-session open usage = total DB allocated minus usage already accounted inside active sessions
        allocated = r.allocated
        if r.kind == "cpu":
            non_session_alloc = max(0, r.allocated - session_used_cpu_sum)
            allocated = non_session_alloc + session_cpu_reserved_total
        elif r.kind == "ram":
            non_session_alloc = max(0, r.allocated - session_used_ram_sum)
            allocated = non_session_alloc + session_ram_reserved_total
        elif r.kind == "vram" and (r.gpu_index is None or r.gpu_index == 0) and session_vram_reserved_total > 0:
            non_session_alloc = max(0, r.allocated - session_used_vram_sum)
            allocated = non_session_alloc + session_vram_reserved_total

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
        session_allocated_cpu=session_cpu_reserved_total,
        session_allocated_ram=session_ram_reserved_total,
        session_allocated_vram=session_vram_reserved_total
    )
