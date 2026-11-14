"""
E3 Resource Allocation Schemas and DTOs
"""
from enum import Enum
from typing import Optional, Dict, List
from pydantic import BaseModel, Field

class AllocationOutcome(str, Enum):
    COMMITTED = "COMMITTED"
    REFUSED = "REFUSED"

class ReleaseOutcome(str, Enum):
    RELEASED = "RELEASED"
    ALREADY_RELEASED = "ALREADY_RELEASED"

class ResourceVector(BaseModel):
    cpu_milli: int = Field(..., ge=1, description="CPU requested in millicores")
    ram_mib: int = Field(..., ge=1, description="RAM requested in MiB")
    vram_mib: int = Field(default=0, ge=0, description="VRAM requested in MiB")

class GPUCapacity(BaseModel):
    gpu_index: int
    resource_id: int
    total_mib: int
    reserved_mib: int
    allocated_mib: int
    free_mib: int

class CapacitySnapshot(BaseModel):
    total_cpu_milli: int
    free_cpu_milli: int
    allocated_cpu_milli: int
    reserved_cpu_milli: int

    total_ram_mib: int
    free_ram_mib: int
    allocated_ram_mib: int
    reserved_ram_mib: int

    gpus: List[GPUCapacity]

class AllocationResult(BaseModel):
    outcome: AllocationOutcome
    allocation_id: Optional[int] = None
    gpu_index: Optional[int] = None
    reason: Optional[str] = None

class ReleaseResult(BaseModel):
    outcome: ReleaseOutcome
    allocation_id: Optional[int] = None
    released_cpu_milli: int = 0
    released_ram_mib: int = 0
    released_vram_mib: int = 0
    gpu_index: Optional[int] = None
