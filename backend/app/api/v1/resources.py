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

class ResourcesResponse(BaseModel):
    resources: List[ResourceItem]

@router.get("", response_model=ResourcesResponse)
def get_resources(db: Session = Depends(get_db)):
    """Returns authoritative resource pool status and allocations"""
    rows = db.query(Resource).order_by(Resource.resource_id.asc()).all()
    items = [
        ResourceItem(
            resource_id=r.resource_id,
            kind=r.kind,
            gpu_index=r.gpu_index,
            total=r.total,
            reserved=r.reserved,
            allocated=r.allocated,
            free=max(0, r.total - r.reserved - r.allocated)
        )
        for r in rows
    ]
    return ResourcesResponse(resources=items)
