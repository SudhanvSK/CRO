"""
Workload Scheduling Queue API Router (E2)
Endpoints:
- GET /api/queue
"""
from typing import List
from datetime import datetime, timezone
from fastapi import APIRouter
from pydantic import BaseModel

from app.core.orchestrator import system_orchestrator

router = APIRouter(prefix="/queue", tags=["Queue"])

class QueueItemResponse(BaseModel):
    job_id: int
    user_id: str
    need_class: int
    cpu_milli: int
    ram_mib: int
    vram_mib: int
    time_limit_s: int
    submitted_at: datetime

class QueueStatusResponse(BaseModel):
    active_policy: str
    admission_paused: bool
    queue_length: int
    items: List[QueueItemResponse]

@router.get("", response_model=QueueStatusResponse)
def get_queue_status():
    """Retrieves current queue contents and active scheduling policy"""
    scheduler = system_orchestrator.e2
    policy_name = scheduler.policy.value if hasattr(scheduler.policy, "value") else str(scheduler.policy)
    is_paused = system_orchestrator.e4_health.is_admission_paused()

    # Get ordered candidates from queue
    candidates = scheduler.queue.get_heap_candidates()
    items = [
        QueueItemResponse(
            job_id=c.job_id,
            user_id=c.user_id,
            need_class=c.need_class,
            cpu_milli=c.cpu_milli,
            ram_mib=c.ram_mib,
            vram_mib=c.vram_mib,
            time_limit_s=c.time_limit_s,
            submitted_at=c.submitted_at.replace(tzinfo=timezone.utc) if c.submitted_at.tzinfo is None else c.submitted_at
        )
        for c in candidates
    ]

    return QueueStatusResponse(
        active_policy=policy_name,
        admission_paused=is_paused,
        queue_length=len(items),
        items=items
    )
