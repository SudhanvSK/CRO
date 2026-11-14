"""
Engine 3: Transaction-Safe Resource Allocation Engine
"""
from app.engines.e3_allocation.service import e3_service, ResourceAllocationService
from app.engines.e3_allocation.schemas import (
    ResourceVector,
    CapacitySnapshot,
    GPUCapacity,
    AllocationResult,
    AllocationOutcome,
    ReleaseResult,
    ReleaseOutcome,
)

__all__ = [
    "e3_service",
    "ResourceAllocationService",
    "ResourceVector",
    "CapacitySnapshot",
    "GPUCapacity",
    "AllocationResult",
    "AllocationOutcome",
    "ReleaseResult",
    "ReleaseOutcome",
]
