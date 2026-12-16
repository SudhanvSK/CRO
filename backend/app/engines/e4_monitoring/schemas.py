"""
E4 Monitoring, Auth & Recovery Schemas
"""
from datetime import datetime
from typing import Optional, List
from enum import Enum
from pydantic import BaseModel, EmailStr, Field

class UserRole(str, Enum):
    STUDENT = "student"
    FACULTY = "faculty"
    ADMIN = "admin"

class LoginRequest(BaseModel):
    user_id: str
    password: str

class TokenResponse(BaseModel):
    token: str
    user_id: str
    role: UserRole
    full_name: str
    expires_at: datetime
    faculty_id: Optional[str] = None
    mobile_number: Optional[str] = None
    avatar_id: Optional[str] = "avatar-1"

class SessionUser(BaseModel):
    user_id: str
    role: UserRole
    full_name: str
    email: str
    faculty_id: Optional[str] = None
    mobile_number: Optional[str] = None
    avatar_id: Optional[str] = "avatar-1"

class JobState(str, Enum):
    QUEUED = "queued"
    ADMITTED = "admitted"
    ALLOCATED = "allocated"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"
    RELEASED = "released"

class HeartbeatPayload(BaseModel):
    attempt_id: int
    job_id: int
    timestamp: Optional[datetime] = None

class WorkerStatus(str, Enum):
    ALIVE = "alive"
    LOST = "lost"
    TERMINATED = "terminated"

class HostHealthStatus(BaseModel):
    is_healthy: bool
    free_memory_mb: float
    admission_paused: bool
    pause_reason: Optional[str] = None
