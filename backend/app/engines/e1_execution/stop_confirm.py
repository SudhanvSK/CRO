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

logger = logging.getLogger("cro.e1.stop")

class StopAndConfirmManager:
    """
    Guarantees that a workload's processes are completely stopped
    and verified before resources are released (BR-12).
    """
    def __init__(self):
        # Maps job_id -> active subprocess.Popen object or PID
        self._active_processes: Dict[int, subprocess.Popen] = {}

    def register_process(self, job_id: int, process: subprocess.Popen) -> None:
        self._active_processes[job_id] = process

    def unregister_process(self, job_id: int) -> None:
        self._active_processes.pop(job_id, None)

    def is_running(self, job_id: int) -> bool:
        proc = self._active_processes.get(job_id)
        if not proc:
            return False
        return proc.poll() is None

    def stop_and_confirm(self, job_id: int, grace_period_s: float = 2.0) -> bool:
        """
        1. Issues SIGTERM.
        2. Waits up to grace_period_s (default 2s).
        3. If still running, issues SIGKILL.
        4. Verifies poll() confirms termination.
        Returns True when zero processes remain.
        """
        proc = self._active_processes.get(job_id)
        if not proc:
            # No process tracked; confirmed already stopped
            return True

        if proc.poll() is not None:
            self.unregister_process(job_id)
            return True

        logger.warning(f"Stopping worker process for job_id={job_id} (PID {proc.pid})")

        try:
            # 1. Send SIGTERM
            proc.terminate()
            start_wait = time.time()
            while time.time() - start_wait < grace_period_s:
                if proc.poll() is not None:
                    logger.info(f"Process PID {proc.pid} terminated cleanly within grace period.")
                    self.unregister_process(job_id)
                    return True
                time.sleep(0.1)

            # 2. If still alive after grace period, send SIGKILL
            logger.warning(f"Process PID {proc.pid} did not exit after {grace_period_s}s. Issuing SIGKILL.")
            proc.kill()
            proc.wait(timeout=2.0)
            self.unregister_process(job_id)
            return True

        except subprocess.TimeoutExpired:
            logger.error(f"Process PID {proc.pid} failed to terminate after SIGKILL.")
            return False
        except Exception as e:
            logger.error(f"Error terminating job {job_id}: {e}", exc_info=True)
            return proc.poll() is not None

stop_manager = StopAndConfirmManager()
stop_and_confirm_manager = stop_manager
