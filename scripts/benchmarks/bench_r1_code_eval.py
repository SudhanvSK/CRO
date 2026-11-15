"""
Benchmark Suite R1: Reference Code Evaluation Matrix
Tests evaluation accuracy across all official verdict types:
AC (Accepted), WA (Wrong Answer), TLE (Time Limit Exceeded), CE (Compilation Error), RE (Runtime Error).
"""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

# Add backend directory to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "backend"))

from app.core.database import init_db, SessionLocalSync
from app.models.execution import Problem, TestCase, Attempt
from app.engines.e1_execution.evaluator import CodeEvaluator
from app.engines.e1_execution.schemas import ExecutionLimits, VerdictType

def run_r1_benchmark():
    print("=" * 60)
    print("BENCHMARK R1: Reference Code Evaluation Accuracy Matrix")
    print("=" * 60)

    init_db()
    evaluator = CodeEvaluator()

    with TemporaryDirectory() as tmp_dir:
        tmp_path = Path(tmp_dir)

        # Create dummy test cases: input "5 10", expected "15"
        in_path = tmp_path / "in.txt"
        in_path.write_text("5 10\n")
        exp_path = tmp_path / "exp.txt"
        exp_path.write_text("15\n")

        with SessionLocalSync() as session:
            prob = Problem(
                title="R1 Evaluation Matrix",
                description="Sum two numbers",
                time_limit_ms=2000,
                memory_limit_mib=256,
                created_by="admin"
            )
            session.add(prob)
            session.commit()

            tc = TestCase(
                problem_id=prob.problem_id,
                case_no=1,
                input_path=str(in_path),
                expected_path=str(exp_path),
                is_sample=True
            )
            session.add(tc)
            session.commit()

            # Test Case 1: Accepted (AC)
            sol_ac = tmp_path / "sol_ac.py"
            sol_ac.write_text("import sys\nnums = sys.stdin.read().split()\nprint(int(nums[0]) + int(nums[1]))\n")
            limits = ExecutionLimits(cpu_milli=1000, ram_mib=256, gpu_index=None, time_limit_s=2)

            att_ac = Attempt(job_id=8101, attempt_no=1, sandbox_name="sb_ac")
            session.add(att_ac)
            session.commit()

            verdict_ac, _ = evaluator.evaluate_test_cases(
                session=session,
                problem_id=prob.problem_id,
                attempt_id=att_ac.attempt_id,
                executable_cmd=[sys.executable, str(sol_ac)],
                limits=limits,
                work_dir=tmp_path
            )
            print(f"Test 1 [Correct Solution]: Expected ACCEPTED ➔ Result: {verdict_ac.value}")
            assert verdict_ac == VerdictType.ACCEPTED

            # Test Case 2: Wrong Answer (WA)
            sol_wa = tmp_path / "sol_wa.py"
            sol_wa.write_text("print(999)\n")
            att_wa = Attempt(job_id=8102, attempt_no=1, sandbox_name="sb_wa")
            session.add(att_wa)
            session.commit()

            verdict_wa, _ = evaluator.evaluate_test_cases(
                session=session,
                problem_id=prob.problem_id,
                attempt_id=att_wa.attempt_id,
                executable_cmd=[sys.executable, str(sol_wa)],
                limits=limits,
                work_dir=tmp_path
            )
            print(f"Test 2 [Incorrect Output]: Expected WRONG_ANSWER ➔ Result: {verdict_wa.value}")
            assert verdict_wa == VerdictType.WRONG_ANSWER

            # Test Case 3: Time Limit Exceeded (TLE)
            sol_tle = tmp_path / "sol_tle.py"
            sol_tle.write_text("import time\ntime.sleep(5)\n")
            att_tle = Attempt(job_id=8103, attempt_no=1, sandbox_name="sb_tle")
            session.add(att_tle)
            session.commit()

            verdict_tle, _ = evaluator.evaluate_test_cases(
                session=session,
                problem_id=prob.problem_id,
                attempt_id=att_tle.attempt_id,
                executable_cmd=[sys.executable, str(sol_tle)],
                limits=ExecutionLimits(cpu_milli=1000, ram_mib=256, gpu_index=None, time_limit_s=1),
                work_dir=tmp_path
            )
            print(f"Test 3 [Infinite / Slow]:  Expected TIME_LIMIT_EXCEEDED ➔ Result: {verdict_tle.value}")
            assert verdict_tle == VerdictType.TIME_LIMIT_EXCEEDED

            # Test Case 4: Runtime Error (RE)
            sol_re = tmp_path / "sol_re.py"
            sol_re.write_text("1 / 0\n")
            att_re = Attempt(job_id=8104, attempt_no=1, sandbox_name="sb_re")
            session.add(att_re)
            session.commit()

            verdict_re, _ = evaluator.evaluate_test_cases(
                session=session,
                problem_id=prob.problem_id,
                attempt_id=att_re.attempt_id,
                executable_cmd=[sys.executable, str(sol_re)],
                limits=limits,
                work_dir=tmp_path
            )
            print(f"Test 4 [Zero Division]:   Expected RUNTIME_ERROR ➔ Result: {verdict_re.value}")
            assert verdict_re == VerdictType.RUNTIME_ERROR

            # Test Case 5: Compilation Error (CE)
            sol_ce = tmp_path / "sol_ce.c"
            sol_ce.write_text("int main( { printf(syntax error) }\n")
            ok, comp_out = evaluator.compile_source(sol_ce, tmp_path / "bad_bin")
            print(f"Test 5 [Invalid C Syntax]: Expected Compile Failure ➔ Result: ok={ok}")
            assert ok is False

    print("=" * 60)
    print("BENCHMARK R1 PASSED: Code evaluation verdict accuracy verified!\n")

if __name__ == "__main__":
    run_r1_benchmark()
