"""
E1 Worker Supervisor & Execution Control Service
Authoritative owner: Abhishek Kuri (01FE24BCS120)
"""
import os
import sys
import time
import threading
import subprocess
import logging
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional, Dict, Any
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.jobs import Job
from app.models.execution import Attempt, Problem
from app.engines.e1_execution.schemas import (
    ExecutionLimits,
    ExecutionSummary,
    VerdictType,
    TerminationReason,
)
from app.engines.e1_execution.stop_confirm import stop_manager
from app.engines.e1_execution.evaluator import code_evaluator
from app.engines.e3_allocation.service import e3_service
from app.engines.e4_monitoring.schemas import JobState
from app.engines.e4_monitoring.state_service import state_service
from app.engines.e4_monitoring.heartbeat_service import heartbeat_service

logger = logging.getLogger("cro.e1.supervisor")

class WorkerSupervisor:
    def __init__(self):
        # Register stop_and_confirm with E4 recovery coordinator
        from app.engines.e4_monitoring.recovery_coordinator import recovery_coordinator
        recovery_coordinator.register_engine_callbacks(
            stop_worker_fn=self.stop_job,
            release_resources_fn=e3_service.release,
            requeue_job_fn=None # Wired during app startup
        )

    def stop_job(self, job_id: int) -> bool:
        """Stops worker processes and confirms termination (BR-12)"""
        return stop_manager.stop_and_confirm(job_id)

    def execute_job(
        self,
        session: Session,
        job_id: int,
        allocation_id: int,
        limits: ExecutionLimits,
        payload_path: str
    ) -> ExecutionSummary:
        """
        Executes an allocated workload through its lifecycle:
        1. Creates execution attempt record.
        2. Registers with heartbeat monitor.
        3. Moves state: allocated -> running.
        4. Launches process in sandbox workspace.
        5. Tracks execution, heartbeats, and timeouts.
        6. Captures outputs and evaluates verdicts.
        7. Stops and confirms process termination.
        8. Transitions state to completed/failed.
        9. Calls E3 to release resources.
        """
        job = session.query(Job).filter(Job.job_id == job_id).first()
        if not job:
            raise ValueError(f"Job {job_id} not found")

        # Determine attempt number: 1 + retry_count (max 3)
        attempt_no = job.retry_count + 1
        sandbox_name = f"cro_worker_{job_id}_{attempt_no}"

        # Step 1: Create Attempt record
        attempt = Attempt(
            job_id=job_id,
            attempt_no=attempt_no,
            sandbox_name=sandbox_name,
            started_at=datetime.now(timezone.utc)
        )
        session.add(attempt)
        session.commit()

        # Step 2: Register worker with E4 heartbeat monitor
        heartbeat_service.register_worker(session, attempt.attempt_id, job_id)

        # Keep worker liveness alive during cold compilation (e.g., 35 concurrent C++/Java builds)
        hb_stop = threading.Event()
        hb_thread = None
        if session.bind and ":memory:" not in str(session.bind.url):
            def _hb_pulse():
                from app.core.database import SessionLocalSync
                while not hb_stop.wait(1.5):
                    try:
                        with SessionLocalSync() as hb_sess:
                            heartbeat_service.record_heartbeat(hb_sess, attempt.attempt_id)
                    except Exception:
                        pass
            hb_thread = threading.Thread(target=_hb_pulse, daemon=True)
            hb_thread.start()

        # Step 3: Transition state to RUNNING
        state_service.transition_job_state(
            session=session,
            job_id=job_id,
            to_state=JobState.RUNNING,
            actor="system:e1",
            reason=f"Worker {sandbox_name} started under limits (CPU={limits.cpu_milli}m, RAM={limits.ram_mib}M)"
        )

        # Setup sandbox directory
        work_dir = settings.STORAGE_BASE_DIR / "runs" / sandbox_name
        work_dir.mkdir(parents=True, exist_ok=True)

        start_time = time.time()
        end_reason = TerminationReason.COMPLETED
        verdict = VerdictType.ACCEPTED
        test_results = []
        stdout_text = ""
        stderr_text = ""
        exit_code = 0

        try:
            # Step 4: Execute Workload
            full_payload = Path(payload_path)
            if not full_payload.is_absolute():
                full_payload = settings.STORAGE_BASE_DIR / payload_path

            if job.type_code == "code_eval" and job.problem_id:
                # Code Evaluation Pipeline (Strictly using selected language toolchain)
                binary_path = work_dir / "solution_bin"
                compile_ok, comp_log = code_evaluator.compile_source(full_payload, binary_path)

                if not compile_ok:
                    end_reason = TerminationReason.ERROR
                    verdict = VerdictType.COMPILATION_ERROR
                    stderr_text = comp_log
                    exit_code = 1
                else:
                    suffix = full_payload.suffix.lower()
                    if suffix in (".c", ".cpp"):
                        candidate_bin = binary_path if binary_path.exists() else (binary_path.with_suffix(".exe") if binary_path.with_suffix(".exe").exists() else binary_path)
                        cmd = [str(candidate_bin)]
                    elif suffix == ".java":
                        cmd = ["java", "-cp", str(work_dir), "-Xmx512m", full_payload.stem]
                    else:
                        cmd = [sys.executable, str(full_payload)]

                    verdict, test_results = code_evaluator.evaluate_test_cases(
                        session=session,
                        problem_id=job.problem_id,
                        attempt_id=attempt.attempt_id,
                        executable_cmd=cmd,
                        limits=limits,
                        work_dir=work_dir
                    )
                    if verdict == VerdictType.TIME_LIMIT_EXCEEDED:
                        end_reason = TerminationReason.TIMEOUT
                    elif verdict != VerdictType.ACCEPTED:
                        end_reason = TerminationReason.ERROR

            else:
                # General Workload / LeetCode Custom Input Execution (Strictly using selected language toolchain)
                compile_failed = False
                if full_payload.exists():
                    suffix = full_payload.suffix.lower()
                    binary_path = work_dir / "solution_bin"
                    compile_ok, comp_log = code_evaluator.compile_source(full_payload, binary_path)
                    if not compile_ok:
                        end_reason = TerminationReason.ERROR
                        verdict = VerdictType.COMPILATION_ERROR
                        stderr_text = comp_log
                        exit_code = 1
                        compile_failed = True
                    else:
                        if suffix in (".c", ".cpp"):
                            candidate_bin = binary_path if binary_path.exists() else (binary_path.with_suffix(".exe") if binary_path.with_suffix(".exe").exists() else binary_path)
                            cmd = [str(candidate_bin)]
                        elif suffix == ".java":
                            cmd = ["java", "-cp", str(work_dir), "-Xmx512m", full_payload.stem]
                        else:
                            cmd = [sys.executable, str(full_payload)]
                elif payload_path and ("import " in payload_path or "sleep" in payload_path or "print" in payload_path):
                    script_file = work_dir / "workload_script.py"
                    with open(script_file, "w", encoding="utf-8") as f:
                        f.write(payload_path)
                    cmd = [sys.executable, str(script_file)]
                else:
                    # Synthetic workload simulation
                    cmd = [sys.executable, "-c", "import time; time.sleep(0.5); print('Workload completed')"]

                if not compile_failed:
                    from app.engines.e1_execution.sandbox_runner import sandbox_runner

                    # Build sandboxed command with container / cgroups v2 / process group limits
                    sandboxed_cmd, env, cgroup_path = sandbox_runner.build_command(
                        command=cmd,
                        limits=limits,
                        work_dir=work_dir,
                        container_name=sandbox_name
                    )

                    # Setup sandbox directory and output log files
                    stdout_file = work_dir / "stdout.txt"
                    stderr_file = work_dir / "stderr.txt"

                    # Check for custom stdin input file
                    stdin_payload_file = full_payload.with_name(f"{full_payload.stem}_stdin.txt")
                    in_f = None
                    if stdin_payload_file.exists():
                        in_f = open(stdin_payload_file, "r", encoding="utf-8", errors="replace")

                    try:
                        # Direct streaming to disk files prevents pipe buffer deadlocks and captures logs in real time
                        with open(stdout_file, "w", encoding="utf-8") as out_f, open(stderr_file, "w", encoding="utf-8") as err_f:
                            popen_kwargs: Dict[str, Any] = {
                                "stdout": out_f,
                                "stderr": err_f,
                                "cwd": str(work_dir),
                                "env": env
                            }
                            if in_f:
                                popen_kwargs["stdin"] = in_f
                            if sys.platform != "win32":
                                popen_kwargs["start_new_session"] = True

                            proc = subprocess.Popen(sandboxed_cmd, **popen_kwargs)
                            stop_manager.register_process(
                                job_id=job_id,
                                process=proc,
                                container_name=sandbox_name,
                                cgroup_path=cgroup_path
                            )

                            # Track process with heartbeats and timeout
                            deadline = start_time + float(limits.time_limit_s)
                            last_beat = start_time

                            while proc.poll() is None:
                                now = time.time()
                                # Emit heartbeats every 2s
                                if now - last_beat >= settings.HEARTBEAT_INTERVAL_SECONDS:
                                    heartbeat_service.record_heartbeat(session, attempt.attempt_id)
                                    last_beat = now

                                # Wall-clock timeout check (Colab anti-starvation / deadlock guard)
                                if now > deadline:
                                    logger.warning(f"Job {job_id} exceeded declared time limit of {limits.time_limit_s}s. Enforcing timeout.")
                                    stop_manager.stop_and_confirm(job_id)
                                    end_reason = TerminationReason.TIMEOUT
                                    verdict = VerdictType.TIME_LIMIT_EXCEEDED
                                    exit_code = 124
                                    break

                                time.sleep(0.1)

                            if end_reason != TerminationReason.TIMEOUT:
                                exit_code = proc.returncode
                                if exit_code != 0:
                                    end_reason = TerminationReason.ERROR
                                    verdict = VerdictType.RUNTIME_ERROR

                        # Read output files safely after process exits or terminates
                        try:
                            if stdout_file.exists():
                                with open(stdout_file, "r", encoding="utf-8", errors="replace") as f:
                                    stdout_text = f.read()
                            if stderr_file.exists():
                                with open(stderr_file, "r", encoding="utf-8", errors="replace") as f:
                                    stderr_text = f.read()

                            if end_reason == TerminationReason.TIMEOUT:
                                timeout_msg = f"[Execution Terminated] Time Limit Exceeded: Process exceeded the time limit of {limits.time_limit_s}s (infinite loop guard enforced)."
                                stderr_text = f"{stderr_text}\n\n{timeout_msg}".strip() if stderr_text else timeout_msg

                            # Helpful automated edge case input diagnostic
                            if stderr_text and any(err in stderr_text for err in [
                                "NoSuchElementException",
                                "ValueError: not enough values to unpack",
                                "EOFError",
                                "IndexError: list index out of range",
                                "java.util.NoSuchElementException"
                            ]):
                                stderr_text += "\n\n[Diagnostic Note] Insufficient Input Detected: The program expected more standard input values than were provided in Custom Input (stdin)."
                        except Exception as read_err:
                            logger.warning(f"Failed to read output logs: {read_err}")
                    finally:
                        if in_f:
                            try:
                                in_f.close()
                            except Exception:
                                pass

        except Exception as e:
            logger.error(f"Execution error for job {job_id}: {e}", exc_info=True)
            end_reason = TerminationReason.ERROR
            verdict = VerdictType.RUNTIME_ERROR
            stderr_text = str(e)
            exit_code = 1
        finally:
            hb_stop.set()
            if hb_thread:
                hb_thread.join(timeout=1.0)
            # Step 7: Confirm process termination
            stop_manager.stop_and_confirm(job_id)

        wall_ms = int((time.time() - start_time) * 1000)

        # Step 8: Update Attempt row and write output logs
        try:
            stdout_file = work_dir / "stdout.txt"
            stderr_file = work_dir / "stderr.txt"
            with open(stdout_file, "w", encoding="utf-8") as f:
                f.write(stdout_text or "")
            with open(stderr_file, "w", encoding="utf-8") as f:
                f.write(stderr_text or "")
            attempt.stdout_path = str(stdout_file.resolve())
            attempt.stderr_path = str(stderr_file.resolve())
        except Exception as log_err:
            logger.warning(f"Failed to write attempt output files for job {job_id}: {log_err}")

        attempt.ended_at = datetime.now(timezone.utc)
        attempt.end_reason = end_reason.value
        attempt.verdict = verdict.value
        session.commit()

        # Mark worker terminated in heartbeat service
        heartbeat_service.terminate_worker(session, attempt.attempt_id)

        # Step 9: Transition Job state to completed or failed
        terminal_state = JobState.COMPLETED if verdict == VerdictType.ACCEPTED else JobState.FAILED
        state_service.transition_job_state(
            session=session,
            job_id=job_id,
            to_state=terminal_state,
            actor="system:e1",
            reason=f"Execution finished with verdict: {verdict.value} (reason: {end_reason.value})"
        )

        # Step 10: Call E3 to release resources
        e3_service.release(session, job_id)

        return ExecutionSummary(
            attempt_id=attempt.attempt_id,
            job_id=job_id,
            attempt_no=attempt_no,
            exit_code=exit_code,
            end_reason=end_reason,
            verdict=verdict,
            wall_time_ms=wall_ms,
            stdout_content=stdout_text,
            stderr_content=stderr_text,
            test_results=test_results
        )

supervisor = WorkerSupervisor()
worker_supervisor = supervisor
