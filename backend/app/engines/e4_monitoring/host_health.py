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

    def get_pause_reason(self) -> str:
        return self._pause_reason or ""

    @staticmethod
    def get_free_memory_mb() -> float:
        """Returns host free physical memory in MiB using OS-native methods"""
        import sys
        if sys.platform == "win32":
            try:
                import ctypes
                class MEMORYSTATUSEX(ctypes.Structure):
                    _fields_ = [
                        ("dwLength", ctypes.c_ulong),
                        ("dwMemoryLoad", ctypes.c_ulong),
                        ("ullTotalPhys", ctypes.c_ulonglong),
                        ("ullAvailPhys", ctypes.c_ulonglong),
                        ("ullTotalPageFile", ctypes.c_ulonglong),
                        ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong),
                        ("ullAvailVirtual", ctypes.c_ulonglong),
                        ("ullAvailExtendedVirtual", ctypes.c_ulonglong)
                    ]
                stat = MEMORYSTATUSEX()
                stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
                ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
                return float(stat.ullAvailPhys / (1024 * 1024))
            except Exception:
                return 16384.0
        else:
            # Linux / Ubuntu 24.04
            try:
                with open("/proc/meminfo", "r") as f:
                    for line in f:
                        if line.startswith("MemAvailable:"):
                            kb = float(line.split()[1])
                            return kb / 1024.0
            except Exception:
                pass
            return 16384.0

    def check_host_health(self, min_free_mb: float = 512.0) -> tuple[bool, Optional[str]]:
        """
        Periodically checks host telemetry. Returns (is_healthy, reason).
        If available physical memory drops below min_free_mb, flags unhealthy.
        """
        free_mb = self.get_free_memory_mb()
        if free_mb < min_free_mb:
            return False, f"Host RAM exhausted: only {free_mb:.1f} MiB available (< {min_free_mb} MiB threshold)"
        return True, None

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
        free_mb = self.get_free_memory_mb()
        return HostHealthStatus(
            is_healthy=not self._admission_paused,
            free_memory_mb=round(free_mb, 1),
            admission_paused=self._admission_paused,
            pause_reason=self._pause_reason
        )

host_health_guard = HostHealthGuard()
