"""
E4 Host Health Guard and Admission Pause Coordination
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
import logging
from typing import Optional, Callable, List
from app.engines.e4_monitoring.schemas import HostHealthStatus

logger = logging.getLogger("cro.e4.health")

class HostHealthGuard:
    def __init__(self):
        self._admission_paused: bool = False
        self._pause_reason: Optional[str] = None
        self._pause_listeners: List[Callable[[bool, Optional[str]], None]] = []

    def subscribe_pause_changed(self, listener: Callable[[bool, Optional[str]], None]) -> None:
        """Subscribe to pause/resume events (e.g. E2 scheduler)"""
        self._pause_listeners.append(listener)

    def is_admission_paused(self) -> bool:
        return self._admission_paused

    def pause_admission(self, reason: str = "Host memory pressure / backend unhealthy", actor: Optional[str] = None) -> None:
        if not self._admission_paused:
            self._admission_paused = True
            self._pause_reason = reason
            actor_str = f" by {actor}" if actor else ""
            logger.warning(f"Admission PAUSED{actor_str}: {reason}")
            self._notify_listeners(True, reason)

    def resume_admission(self, actor: Optional[str] = None) -> None:
        if self._admission_paused:
            self._admission_paused = False
            reason = self._pause_reason
            self._pause_reason = None
            actor_str = f" by {actor}" if actor else ""
            logger.info(f"Admission RESUMED{actor_str}: host health restored")
            self._notify_listeners(False, reason)

    def _notify_listeners(self, paused: bool, reason: Optional[str]) -> None:
        for cb in self._pause_listeners:
            try:
                cb(paused, reason)
            except Exception as e:
                logger.error(f"Error notifying pause listener: {e}")

    def get_status(self) -> HostHealthStatus:
        return HostHealthStatus(
            is_healthy=not self._admission_paused,
            free_memory_mb=16384.0, # Telemetry baseline
            admission_paused=self._admission_paused,
            pause_reason=self._pause_reason
        )

host_health_guard = HostHealthGuard()
