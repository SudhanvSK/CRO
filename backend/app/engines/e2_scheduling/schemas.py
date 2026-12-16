"""
E2 Workload Scheduling Schemas
"""
from datetime import datetime
from typing import Optional, List, Dict
from enum import Enum
from pydantic import BaseModel, Field

class SchedulingPolicy(str, Enum):
    FCFS = "fcfs"
    PRIORITY_BY_NEED = "need_based_priority"

class WorkloadSubmission(BaseModel):
    workload_type: str
    cpu_milli: int = Field(..., gt=0)
    ram_mib: int = Field(..., gt=0)
    vram_mib: int = Field(default=0, ge=0)
    time_limit_s: int = Field(..., gt=0)
    payload_path: Optional[str] = None
    lab_session_id: Optional[int] = None
    problem_id: Optional[int] = None

class QueueEntry(BaseModel):
    job_id: int
    user_id: str
    need_class: int
    submitted_at: datetime
    cpu_milli: int
    ram_mib: int
    vram_mib: int
    time_limit_s: int
    lab_session_id: Optional[int] = None
    is_cancelled: bool = False

    class Config:
        arbitrary_types_allowed = True
