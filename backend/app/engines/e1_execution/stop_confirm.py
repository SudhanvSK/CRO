"""
E1 Stop and Confirm Termination Manager
Authoritative owner: Abhishek Kuri (01FE24BCS120)
"""
import os
import signal
import time
import subprocess
import logging
from typing import Optional, Dict
from pathlib import Path

from app.engines.e1_execution.sandbox_runner import sandbox_runner

logger = logging.getLogger("cro.e1.stop")

class StopAndConfirmManager:
    """
    Guarantees that a workload's processes are completely stopped
    and verified before resources are released (BR-12).
    Enforces complete process-tree termination.
    """
    def __init__(self):
        # Maps job_id -> (subprocess.Popen, Optional[str] container_name, Optional[Path] cgroup_path)
        self._active_processes: Dict[int, subprocess.Popen] = {}
        self._container_names: Dict[int, str] = {}
        self._cgroup_paths: Dict[int, Path] = {}

    def register_process(
        self,
        job_id: int,
        process: subprocess.Popen,
        container_name: Optional[str] = None,
        cgroup_path: Optional[Path] = None
    ) -> None:
        self._active_processes[job_id] = process
        if container_name:
            self._container_names[job_id] = container_name
        if cgroup_path:
            self._cgroup_paths[job_id] = cgroup_path

    def unregister_process(self, job_id: int) -> None:
        self._active_processes.pop(job_id, None)
        self._container_names.pop(job_id, None)
        self._cgroup_paths.pop(job_id, None)

    def is_running(self, job_id: int) -> bool:
        proc = self._active_processes.get(job_id)
        if not proc:
            return False
        return proc.poll() is None

    def stop_and_confirm(self, job_id: int, grace_period_s: float = 2.0) -> bool:
        """
        1. Issues SIGTERM to complete process tree / container.
        2. Waits up to grace_period_s (default 2s).
        3. If still running, issues SIGKILL.
        4. Verifies poll() / container status confirms termination.
        Returns True when zero processes remain.
        """
        proc = self._active_processes.get(job_id)
        container_name = self._container_names.get(job_id)
        cgroup_path = self._cgroup_paths.get(job_id)

        if not proc and not container_name and not cgroup_path:
            return True

        if proc and proc.poll() is not None and not container_name:
            self.unregister_process(job_id)
            return True

        logger.warning(f"Stopping worker process tree for job_id={job_id}")

        success = sandbox_runner.terminate_process_tree(
            proc=proc,
            container_name=container_name,
            cgroup_path=cgroup_path,
            grace_period_s=grace_period_s
        )

        self.unregister_process(job_id)
        return success

stop_manager = StopAndConfirmManager()
stop_and_confirm_manager = stop_manager
