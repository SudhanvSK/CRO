"""
Administration & Platform Control API Router (Admin only)
Endpoints:
- PUT  /api/admin/policy
- POST /api/admin/admission/pause
- POST /api/admin/admission/resume
- GET  /api/admin/reconcile
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_role
from app.engines.e4_monitoring.schemas import SessionUser
from app.engines.e2_scheduling.schemas import SchedulingPolicy
from app.core.orchestrator import system_orchestrator

router = APIRouter(prefix="/admin", tags=["Administration"])

class PolicyUpdateRequest(BaseModel):
    policy: str = Field(..., example="fcfs", description="'fcfs' or 'need_based_priority'")

class PauseRequest(BaseModel):
    reason: str = Field("Manual maintenance pause", example="Host memory maintenance")

@router.put("/policy")
def set_policy(
    req: PolicyUpdateRequest,
    current_user: SessionUser = Depends(require_role(["admin"]))
):
    """Switches the active scheduling policy (FCFS vs Priority by Need)"""
    val = req.policy.lower().strip()
    if val in ["fcfs", "first_come_first_served"]:
        system_orchestrator.e2.set_policy(SchedulingPolicy.FCFS)
    elif val in ["need_based_priority", "priority_by_need", "priority"]:
        system_orchestrator.e2.set_policy(SchedulingPolicy.PRIORITY_BY_NEED)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown policy '{req.policy}'. Valid policies: 'fcfs', 'need_based_priority'"
        )

    # Wake admission loop to re-evaluate queue under new policy
    system_orchestrator._admission_event.set()

    return {
        "active_policy": system_orchestrator.e2.policy.value,
        "updated_by": current_user.user_id
    }

@router.post("/admission/pause")
def pause_admission(
    req: PauseRequest = PauseRequest(),
    current_user: SessionUser = Depends(require_role(["admin"]))
):
    """Manually pauses job admissions"""
    system_orchestrator.e4_health.pause_admission(
        reason=req.reason,
        actor=f"user:{current_user.user_id}"
    )
    return {
        "admission_paused": True,
        "reason": req.reason,
        "paused_by": current_user.user_id
    }

@router.post("/admission/resume")
def resume_admission(
    current_user: SessionUser = Depends(require_role(["admin"]))
):
    """Manually resumes job admissions"""
    system_orchestrator.e4_health.resume_admission(
        actor=f"user:{current_user.user_id}"
    )
    # Trigger admission check
    system_orchestrator._admission_event.set()

    return {
        "admission_paused": False,
        "resumed_by": current_user.user_id
    }

@router.get("/reconcile")
def run_allocation_reconciliation(
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(require_role(["admin"]))
):
    """Runs authoritative E3 allocation reconciliation audit"""
    reconciliation = system_orchestrator.e3.reconcile_allocations(db)
    return {
        "reconciled": reconciliation["reconciled"],
        "active_allocations": reconciliation["active_allocations"],
        "resource_checks": reconciliation["checks"]
    }
