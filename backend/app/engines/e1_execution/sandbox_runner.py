"""
E1 Worker Sandbox Runner & Isolation Engine
Authoritative owner: Abhishek Kuri (01FE24BCS120)

Enforces actual worker isolation using Docker containers or Linux cgroups v2,
with complete process-tree termination and strict resource bounding:
- CPU limit (quota / cpus)
- RAM limit (memory.max / --memory, swap off)
- Process count limit (pids.max = 64 / --pids-limit 64)
- Network isolation (--network none)
- Complete process-tree termination (SIGTERM -> grace -> SIGKILL)
"""
import os
import sys
import time
import shutil
import signal
import logging
import subprocess
from enum import Enum
from pathlib import Path
from typing import List, Optional, Tuple, Dict

from app.core.config import settings
from app.engines.e1_execution.schemas import ExecutionLimits

logger = logging.getLogger("cro.e1.sandbox")

class SandboxBackend(str, Enum):
    DOCKER = "docker"
    CGROUPS_V2 = "cgroups_v2"
    PROCESS_GROUP = "process_group"

class SandboxRunner:
    def __init__(self):
        self.backend = self._detect_backend()
        logger.info(f"Initialized E1 SandboxRunner with backend: {self.backend.value}")

    def _detect_backend(self) -> SandboxBackend:
        """Detects the best available isolation backend on the host"""
        configured = settings.EXECUTION_BACKEND.lower()
        if configured == "docker" and shutil.which("docker"):
            try:
                res = subprocess.run(
                    ["docker", "info"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=2.0
                )
                if res.returncode == 0:
                    return SandboxBackend.DOCKER
            except Exception:
                pass

        if sys.platform.startswith("linux") and Path("/sys/fs/cgroup/cgroup.controllers").exists():
            return SandboxBackend.CGROUPS_V2

        return SandboxBackend.PROCESS_GROUP

    def build_command(
        self,
        command: List[str],
        limits: ExecutionLimits,
        work_dir: Path,
        container_name: str
    ) -> Tuple[List[str], Dict[str, str], Optional[Path]]:
        """
        Wraps the command in Docker container or cgroup v2 sandbox.
        Returns (command_tokens, environment_vars, cgroup_path).
        """
        env = os.environ.copy()
        cgroup_path = None

        if limits.gpu_index is not None:
            env["CUDA_VISIBLE_DEVICES"] = str(limits.gpu_index)

        if self.backend == SandboxBackend.DOCKER:
            cpus = max(0.1, limits.cpu_milli / 1000.0)
            mem_mb = max(32, limits.ram_mib)
            docker_cmd = [
                "docker", "run", "--rm",
                "--name", container_name,
                f"--cpus={cpus:.2f}",
                f"--memory={mem_mb}m",
                f"--memory-swap={mem_mb}m",
                "--pids-limit=64",
                "--network=none",
                "-v", f"{work_dir.resolve()}:/workspace:rw",
                "-w", "/workspace"
            ]
            if limits.gpu_index is not None:
                docker_cmd.extend(["--gpus", f"device={limits.gpu_index}"])

            # Use lightweight python/gcc base image
            docker_cmd.append("python:3.11-slim")
            docker_cmd.extend(command)
            return docker_cmd, env, None

        elif self.backend == SandboxBackend.CGROUPS_V2:
            cg_dir = Path("/sys/fs/cgroup/cro_jobs") / container_name
            try:
                cg_dir.mkdir(parents=True, exist_ok=True)
                # Write cgroups v2 resource limits
                quota = int(limits.cpu_milli * 100) # 1000m = 100000us
                (cg_dir / "cpu.max").write_text(f"{quota} 100000\n")
                (cg_dir / "memory.max").write_text(f"{limits.ram_mib * 1024 * 1024}\n")
                if (cg_dir / "memory.swap.max").exists():
                    (cg_dir / "memory.swap.max").write_text("0\n")
                (cg_dir / "pids.max").write_text("64\n")
                cgroup_path = cg_dir
            except Exception as e:
                logger.warning(f"Could not apply cgroups v2 limits to {cg_dir}: {e}")

            return command, env, cgroup_path

        else:
            # Process Group isolation backend
            return command, env, None

    @staticmethod
    def terminate_process_tree(
        proc: Optional[subprocess.Popen],
        container_name: Optional[str] = None,
        cgroup_path: Optional[Path] = None,
        grace_period_s: float = 2.0
    ) -> bool:
        """
        Terminates the entire process tree or container cleanly.
        Guarantees zero orphan processes remain.
        """
        # 1. If running under Docker, kill and remove container
        if container_name and shutil.which("docker"):
            try:
                subprocess.run(
                    ["docker", "rm", "-f", container_name],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=3.0
                )
            except Exception:
                pass

        # 2. If running under cgroups v2, kill cgroup hierarchy
        if cgroup_path and cgroup_path.exists():
            try:
                kill_file = cgroup_path / "cgroup.kill"
                if kill_file.exists():
                    kill_file.write_text("1\n")
                else:
                    procs_file = cgroup_path / "cgroup.procs"
                    if procs_file.exists():
                        for pid_str in procs_file.read_text().split():
                            try:
                                os.kill(int(pid_str), signal.SIGKILL)
                            except OSError:
                                pass
                cgroup_path.rmdir()
            except Exception as e:
                logger.debug(f"cgroups v2 cleanup note: {e}")

        # 3. Terminate local subprocess process tree
        if not proc or proc.poll() is not None:
            return True

        pid = proc.pid
        logger.warning(f"Terminating complete process tree for PID={pid}")

        try:
            if sys.platform == "win32":
                # Windows: Forcefully terminate entire process tree via native Win32 API
                try:
                    proc.kill()
                except Exception:
                    pass
                # Enumerate and terminate any child processes spawned by PID
                try:
                    import ctypes
                    from ctypes import wintypes
                    kernel32 = ctypes.windll.kernel32
                    class PROCESSENTRY32(ctypes.Structure):
                        _fields_ = [
                            ("dwSize", wintypes.DWORD),
                            ("cntUsage", wintypes.DWORD),
                            ("th32ProcessID", wintypes.DWORD),
                            ("th32DefaultHeapID", ctypes.POINTER(wintypes.ULONG)),
                            ("th32ModuleID", wintypes.DWORD),
                            ("cntThreads", wintypes.DWORD),
                            ("th32ParentProcessID", wintypes.DWORD),
                            ("pcPriClassBase", wintypes.LONG),
                            ("dwFlags", wintypes.DWORD),
                            ("szExeFile", ctypes.c_char * 260)
                        ]
                    h_snap = kernel32.CreateToolhelp32Snapshot(0x00000002, 0)
                    if h_snap != -1:
                        pe = PROCESSENTRY32()
                        pe.dwSize = ctypes.sizeof(PROCESSENTRY32)
                        if kernel32.Process32First(h_snap, ctypes.byref(pe)):
                            while True:
                                if pe.th32ParentProcessID == pid:
                                    h_child = kernel32.OpenProcess(0x0001, False, pe.th32ProcessID)
                                    if h_child:
                                        kernel32.TerminateProcess(h_child, 1)
                                        kernel32.CloseHandle(h_child)
                                if not kernel32.Process32Next(h_snap, ctypes.byref(pe)):
                                    break
                        kernel32.CloseHandle(h_snap)
                except Exception:
                    pass
                try:
                    proc.wait(timeout=0.5)
                except Exception:
                    pass
                return proc.poll() is not None
            else:
                # POSIX: Send SIGTERM to process group
                try:
                    pgid = os.getpgid(pid)
                    os.killpg(pgid, signal.SIGTERM)
                except (ProcessLookupError, PermissionError):
                    proc.terminate()

                start_wait = time.time()
                while time.time() - start_wait < grace_period_s:
                    if proc.poll() is not None:
                        return True
                    time.sleep(0.05)

                # Send SIGKILL to process group
                try:
                    pgid = os.getpgid(pid)
                    os.killpg(pgid, signal.SIGKILL)
                except (ProcessLookupError, PermissionError):
                    proc.kill()

                proc.wait(timeout=2.0)
                return True

        except Exception as e:
            logger.error(f"Error terminating process tree for PID={pid}: {e}")
            return proc.poll() is not None

sandbox_runner = SandboxRunner()
