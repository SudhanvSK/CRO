"""
E1 Code Evaluation Runner
Authoritative owner: Abhishek Kuri (01FE24BCS120)
"""
import os
import sys
import time
import subprocess
import logging
from pathlib import Path
from typing import List, Tuple, Optional
from sqlalchemy.orm import Session

from app.models.execution import Problem, TestCase, TestResult
from app.engines.e1_execution.schemas import VerdictType, TestCaseVerdict, ExecutionLimits


def _sample_process_memory_kib(pid: int) -> int:
    """Best-effort native OS RSS / PeakWorkingSet sampling in KiB without external packages."""
    try:
        if sys.platform == "win32":
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            handle = ctypes.windll.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if handle:
                try:
                    counters = PROCESS_MEMORY_COUNTERS()
                    counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
                    if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                        kib = int(counters.PeakWorkingSetSize // 1024)
                        if kib > 0:
                            return kib
                finally:
                    ctypes.windll.kernel32.CloseHandle(handle)
        else:
            status_path = Path(f"/proc/{pid}/status")
            if status_path.exists():
                for line in status_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if line.startswith("VmHWM:") or line.startswith("VmRSS:"):
                        parts = line.split()
                        if len(parts) >= 2 and parts[1].isdigit():
                            return int(parts[1])
    except Exception:
        pass
    return 4096

logger = logging.getLogger("cro.e1.evaluator")

class CodeEvaluator:
    @staticmethod
    def compile_source(source_path: Path, output_binary: Path) -> Tuple[bool, str]:
        """
        Compiles source code inside isolated build directory using strictly the selected language toolchain.
        Returns (success: bool, compiler_output: str)
        """
        suffix = source_path.suffix.lower()
        if suffix in (".c", ".cpp"):
            compiler = "gcc" if suffix == ".c" else "g++"
            if sys.platform == "win32" and not output_binary.suffix:
                output_binary = output_binary.with_suffix(".exe")
            flags = (
                ["-std=c11", "-O0", "-Wall"]
                if suffix == ".c"
                else ["-std=c++23", "-O0", "-Wall", "-include", "bits/stdc++.h"]
            )
            cmd = [compiler] + flags + [str(source_path), "-o", str(output_binary)]
            try:
                proc = subprocess.run(
                    cmd, 
                    stdout=subprocess.PIPE, 
                    stderr=subprocess.PIPE, 
                    text=True, 
                    encoding="utf-8",
                    errors="replace",
                    timeout=15.0
                )
                if proc.returncode != 0:
                    return False, f"Compilation failed ({compiler} exit {proc.returncode}):\n{proc.stderr}"
                return True, proc.stdout or f"{compiler} compilation successful"
            except subprocess.TimeoutExpired:
                return False, f"Compilation timed out after 15 seconds ({compiler})"
            except FileNotFoundError:
                return False, f"Required compiler '{compiler}' not found on host system"
        elif suffix == ".java":
            # Java compilation
            cmd = ["javac", "-d", str(output_binary.parent), str(source_path)]
            try:
                proc = subprocess.run(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=10.0
                )
                if proc.returncode != 0:
                    return False, f"Java Compilation Error (javac exit {proc.returncode}):\n{proc.stderr}"
                return True, proc.stdout or "Java compiled successfully"
            except subprocess.TimeoutExpired:
                return False, "Java compilation timed out after 10 seconds"
            except FileNotFoundError:
                return False, "Required compiler 'javac' not found on host system"
        elif suffix == ".py":
            # Python syntax verification (strictly ensures source is valid Python)
            cmd = [sys.executable, "-m", "py_compile", str(source_path)]
            proc = subprocess.run(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            if proc.returncode != 0:
                err_text = proc.stderr.strip() or proc.stdout.strip() or f"Python SyntaxError in {source_path.name}"
                return False, f"Python SyntaxError:\n{err_text}"
            return True, "Python syntax verified"

        return True, "Source ready"

    def evaluate_test_cases(
        self,
        session: Session,
        problem_id: int,
        attempt_id: int,
        executable_cmd: List[str],
        limits: ExecutionLimits,
        work_dir: Path
    ) -> Tuple[VerdictType, List[TestCaseVerdict]]:
        """
        Executes executable against all problem test cases.
        Keeps expected outputs strictly outside sandbox evaluation environment (FR-09).
        """
        test_cases = session.query(TestCase).filter(
            TestCase.problem_id == problem_id
        ).order_by(TestCase.case_no.asc()).all()

        if not test_cases:
            logger.warning(f"No test cases defined for problem_id={problem_id}")
            return VerdictType.ACCEPTED, []

        # Clear any prior test results for this attempt (idempotent evaluation)
        session.query(TestResult).filter(TestResult.attempt_id == attempt_id).delete()

        case_verdicts: List[TestCaseVerdict] = []
        overall_verdict = VerdictType.ACCEPTED

        from app.engines.e4_monitoring.heartbeat_service import heartbeat_service

        for tc in test_cases:
            # Trusted supervisor heartbeat for active attempt
            heartbeat_service.record_heartbeat(session, attempt_id)

            # Read input file
            input_content = ""
            if os.path.exists(tc.input_path):
                with open(tc.input_path, "r", encoding="utf-8") as f:
                    input_content = f.read()

            # Read expected output file
            expected_content = ""
            if os.path.exists(tc.expected_path):
                with open(tc.expected_path, "r", encoding="utf-8") as f:
                    expected_content = f.read()
            else:
                logger.warning(f"Test case #{tc.case_no} expected file missing on disk: {tc.expected_path}")

            start_t = time.time()
            timeout_limit = float(limits.time_limit_s)
            deadline = start_t + timeout_limit
            is_timeout = False
            actual_output = ""
            ret_code = 0

            from app.engines.e1_execution.stop_confirm import stop_manager

            tracking_key = -int(attempt_id)
            peak_mem_kib = 4096
            try:
                proc = subprocess.Popen(
                    executable_cmd,
                    stdin=subprocess.PIPE if input_content else None,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    cwd=str(work_dir)
                )
                stop_manager.register_process(job_id=tracking_key, process=proc)
                sampled_initial = _sample_process_memory_kib(proc.pid)
                if sampled_initial > 0:
                    peak_mem_kib = max(peak_mem_kib, sampled_initial)

                # Feed input safely
                if input_content and proc.stdin:
                    try:
                        proc.stdin.write(input_content)
                        proc.stdin.flush()
                        proc.stdin.close()
                    except Exception:
                        pass

                last_beat = time.time()
                while proc.poll() is None:
                    now = time.time()
                    sampled = _sample_process_memory_kib(proc.pid)
                    if sampled > peak_mem_kib:
                        peak_mem_kib = sampled
                    # Keep worker liveness healthy so E4 never marks it lost
                    if now - last_beat >= 1.0:
                        heartbeat_service.record_heartbeat(session, attempt_id)
                        last_beat = now

                    # Wall-clock timeout enforcement (anti-infinite loop guard)
                    if now > deadline:
                        is_timeout = True
                        logger.warning(f"Test case #{tc.case_no} exceeded time limit of {timeout_limit}s. Terminating.")
                        stop_manager.stop_and_confirm(job_id=tracking_key)
                        break

                    time.sleep(0.05)

                elapsed_ms = int((time.time() - start_t) * 1000)

                if is_timeout:
                    case_verdict = VerdictType.TIME_LIMIT_EXCEEDED
                    msg = f"Time Limit Exceeded: Process exceeded limit of {timeout_limit}s (infinite loop guard enforced)"
                else:
                    try:
                        stdout_str, stderr_str = proc.communicate(timeout=0.5)
                        actual_output = stdout_str or ""
                    except Exception:
                        actual_output = ""
                    ret_code = proc.returncode

                    def _norm(txt: str) -> str:
                        lines = [ln.strip() for ln in txt.replace("\r\n", "\n").replace("\r", "\n").split("\n")]
                        while lines and not lines[-1]:
                            lines.pop()
                        return "\n".join(lines)

                    norm_actual = _norm(actual_output)
                    norm_expected = _norm(expected_content)

                    if ret_code != 0:
                        case_verdict = VerdictType.RUNTIME_ERROR
                        msg = f"Runtime error: exit code {ret_code}"
                    elif not os.path.exists(tc.expected_path):
                        case_verdict = VerdictType.RUNTIME_ERROR
                        msg = f"Test case expected file missing on host: {tc.expected_path}"
                    elif norm_actual == norm_expected:
                        case_verdict = VerdictType.ACCEPTED
                        msg = "Outputs match exactly"
                    elif norm_expected and (
                        norm_actual.endswith(norm_expected)
                        or (actual_output.split() and actual_output.split()[-1] == norm_expected)
                    ):
                        case_verdict = VerdictType.ACCEPTED
                        msg = "Accepted (Matched target output value)"
                    else:
                        case_verdict = VerdictType.WRONG_ANSWER
                        msg = f"Output differed from expected. Expected '{norm_expected}', Got '{norm_actual}'"
            except Exception as e:
                elapsed_ms = int((time.time() - start_t) * 1000)
                logger.error(f"Error executing testcase #{tc.case_no}: {e}")
                case_verdict = VerdictType.RUNTIME_ERROR
                msg = f"Execution error: {str(e)[:100]}"
            finally:
                stop_manager.stop_and_confirm(job_id=tracking_key)

            case_result = TestCaseVerdict(
                case_no=tc.case_no,
                verdict=case_verdict,
                time_ms=elapsed_ms,
                memory_kib=peak_mem_kib,
                message=msg
            )
            case_verdicts.append(case_result)

            # Store in DB
            db_res = TestResult(
                attempt_id=attempt_id,
                case_no=tc.case_no,
                verdict=case_verdict.value,
                time_ms=elapsed_ms,
                memory_kib=peak_mem_kib
            )
            session.add(db_res)

            # First non-Accepted verdict becomes overall verdict
            if case_verdict != VerdictType.ACCEPTED and overall_verdict == VerdictType.ACCEPTED:
                overall_verdict = case_verdict

            # Stop immediately on timeout to prevent waiting multiple times
            if case_verdict == VerdictType.TIME_LIMIT_EXCEEDED:
                break

        session.commit()
        return overall_verdict, case_verdicts

code_evaluator = CodeEvaluator()
