"""
Engine 4: Job Monitoring & Recovery Engine
"""
from app.engines.e4_monitoring.auth_service import auth_service, AuthService
from app.engines.e4_monitoring.state_service import (
    state_service, 
    StateTrackingService, 
    InvalidStateTransitionError
)
from app.engines.e4_monitoring.heartbeat_service import heartbeat_service, HeartbeatMonitorService
from app.engines.e4_monitoring.recovery_coordinator import recovery_coordinator, RecoveryCoordinator
from app.engines.e4_monitoring.host_health import host_health_guard, HostHealthGuard
from app.engines.e4_monitoring.schemas import (
    UserRole,
    SessionUser,
    LoginRequest,
    TokenResponse,
    JobState,
    HeartbeatPayload,
    WorkerStatus,
    HostHealthStatus
)

__all__ = [
    "auth_service",
    "AuthService",
    "state_service",
    "StateTrackingService",
    "InvalidStateTransitionError",
    "heartbeat_service",
    "HeartbeatMonitorService",
    "recovery_coordinator",
    "RecoveryCoordinator",
    "host_health_guard",
    "HostHealthGuard",
    "UserRole",
    "SessionUser",
    "LoginRequest",
    "TokenResponse",
    "JobState",
    "HeartbeatPayload",
    "WorkerStatus",
    "HostHealthStatus",
]
