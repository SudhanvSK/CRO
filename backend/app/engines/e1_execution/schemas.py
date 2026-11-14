"""
E1 Process Execution Schemas
"""
from typing import Optional, List
from enum import Enum
from pydantic import BaseModel, Field

class VerdictType(str, Enum):
    ACCEPTED = "Accepted"
    WRONG_ANSWER = "Wrong Answer"
    COMPILATION_ERROR = "Compilation Error"
    RUNTIME_ERROR = "Runtime Error"
    TIME_LIMIT_EXCEEDED = "Time Limit Exceeded"
    MEMORY_LIMIT_EXCEEDED = "Memory Limit Exceeded"

class TerminationReason(str, Enum):
    COMPLETED = "completed"
    TIMEOUT = "timeout"
    MEMORY_LIMIT = "memory_limit"
    WORKER_LOST = "worker_lost"
    CANCELLED = "cancelled"
    ERROR = "error"

class ExecutionLimits(BaseModel):
    cpu_milli: int = Field(..., gt=0)
    ram_mib: int = Field(..., gt=0)
    vram_mib: int = Field(default=0, ge=0)
    time_limit_s: int = Field(..., gt=0)
    gpu_index: Optional[int] = None

class TestCaseVerdict(BaseModel):
    case_no: int
    verdict: VerdictType
    time_ms: int
    memory_kib: int
    message: Optional[str] = None

class ExecutionSummary(BaseModel):
    attempt_id: int
    job_id: int
    attempt_no: int
    exit_code: int
    end_reason: TerminationReason
    verdict: VerdictType
    wall_time_ms: int
    stdout_content: str = ""
    stderr_content: str = ""
    test_results: List[TestCaseVerdict] = []
