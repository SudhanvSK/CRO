"""
Unit Tests for Engine 1: Process Execution & Code Evaluation
"""
import pytest
import sys
from pathlib import Path
from datetime import datetime, timezone
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.base import Base
from app.models.resources import Resource, Allocation
from app.models.users import User
from app.models.jobs import Job, WorkloadType
from app.models.execution import Problem, TestCase, Attempt, TestResult
from app.engines.e1_execution.supervisor import WorkerSupervisor
from app.engines.e1_execution.stop_confirm import StopAndConfirmManager
from app.engines.e1_execution.evaluator import CodeEvaluator
from app.engines.e1_execution.schemas import ExecutionLimits, VerdictType, TerminationReason
from app.engines.e3_allocation.service import ResourceAllocationService
from app.engines.e3_allocation.schemas import ResourceVector

@pytest.fixture
def execution_db(tmp_path):
    """Isolated database session for E1 tests with temporary files"""
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)

    with Session(engine) as session:
        # User
        user = User(user_id="e1_user", role="student", full_name="E1 Tester", email="e1@k.in", password_hash="h")
        session.add(user)

        # Workload types
        wt1 = WorkloadType(type_code="mixed", name="Mixed", default_need_class=3, max_time_limit_s=300,
                           max_cpu_milli=16000, max_ram_mib=65536, max_vram_mib=0)
        wt2 = WorkloadType(type_code="code_eval", name="Code Eval", default_need_class=2, max_time_limit_s=30,
                           max_cpu_milli=4000, max_ram_mib=4096, max_vram_mib=0)
        session.add_all([wt1, wt2])

        # Resources: CPU 10000 (res 1000), RAM 50000 (res 5000)
        cpu = Resource(resource_id=1, kind="cpu", gpu_index=None, total=10000, reserved=1000, allocated=0)
        ram = Resource(resource_id=2, kind="ram", gpu_index=None, total=50000, reserved=5000, allocated=0)
        session.add_all([cpu, ram])
        session.commit()

        yield session

def test_normal_process_execution(execution_db, tmp_path):
    supervisor = WorkerSupervisor()
    e3 = ResourceAllocationService()

    # Create dummy script that sleeps briefly and exits 0
    script = tmp_path / "normal_script.py"
    script.write_text("import time\ntime.sleep(0.2)\nprint('Script finished successfully')\n")

    # Create job & allocation
    job = Job(
        job_id=701, user_id="e1_user", type_code="mixed", cpu_milli=1000, ram_mib=1024,
        vram_mib=0, time_limit_s=5, payload_path=str(script), need_class=3, state="allocated"
    )
    execution_db.add(job)
    execution_db.commit()

    alloc_res = e3.allocate(execution_db, 701, ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=0))
    assert alloc_res.outcome.value == "COMMITTED"

    limits = ExecutionLimits(cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=5)
    summary = supervisor.execute_job(
        session=execution_db,
        job_id=701,
        allocation_id=alloc_res.allocation_id,
        limits=limits,
        payload_path=str(script)
    )

    assert summary.verdict == VerdictType.ACCEPTED
    assert summary.exit_code == 0
    assert summary.end_reason == TerminationReason.COMPLETED
    assert "Script finished successfully" in summary.stdout_content

    # Verify job state changed to released (via completed -> released)
    updated_job = execution_db.query(Job).filter(Job.job_id == 701).first()
    assert updated_job.state == "released"

def test_timeout_enforcement_and_termination(execution_db, tmp_path):
    """Tests wall-clock timeout: infinite loop process must be terminated and classified TLE (NFR-10)"""
    supervisor = WorkerSupervisor()
    e3 = ResourceAllocationService()

    # Infinite loop script
    script = tmp_path / "infinite_loop.py"
    script.write_text("import time\nwhile True:\n    time.sleep(0.1)\n")

    job = Job(
        job_id=702, user_id="e1_user", type_code="mixed", cpu_milli=1000, ram_mib=1024,
        vram_mib=0, time_limit_s=1, payload_path=str(script), need_class=3, state="allocated"
    )
    execution_db.add(job)
    execution_db.commit()

    alloc_res = e3.allocate(execution_db, 702, ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=0))

    # Declared time limit = 1 second
    limits = ExecutionLimits(cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=1)
    summary = supervisor.execute_job(
        session=execution_db,
        job_id=702,
        allocation_id=alloc_res.allocation_id,
        limits=limits,
        payload_path=str(script)
    )

    assert summary.verdict == VerdictType.TIME_LIMIT_EXCEEDED
    assert summary.end_reason == TerminationReason.TIMEOUT
    assert summary.exit_code == 124

    # Verify job state is released and resources returned
    updated_job = execution_db.query(Job).filter(Job.job_id == 702).first()
    assert updated_job.state == "released"

def test_code_evaluation_pipeline(execution_db, tmp_path):
    """Tests code evaluation pipeline: compile, execute test cases, compare outside sandbox (FR-09)"""
    supervisor = WorkerSupervisor()
    e3 = ResourceAllocationService()

    # 1. Create Problem
    prob = Problem(
        problem_id=1, created_by="e1_user", title="Sum Two Numbers",
        description="Add a and b", time_limit_ms=2000, memory_limit_mib=256
    )
    execution_db.add(prob)

    # 2. Create Test Cases
    tc1_in = tmp_path / "tc1_in.txt"
    tc1_in.write_text("3 5\n")
    tc1_exp = tmp_path / "tc1_exp.txt"
    tc1_exp.write_text("8")

    tc2_in = tmp_path / "tc2_in.txt"
    tc2_in.write_text("10 20\n")
    tc2_exp = tmp_path / "tc2_exp.txt"
    tc2_exp.write_text("30")

    tc1 = TestCase(problem_id=1, case_no=1, input_path=str(tc1_in), expected_path=str(tc1_exp), is_sample=True)
    tc2 = TestCase(problem_id=1, case_no=2, input_path=str(tc2_in), expected_path=str(tc2_exp), is_sample=False)
    execution_db.add_all([tc1, tc2])
    execution_db.commit()

    # 3. Create Correct Solution (Python script for cross-platform test)
    sol_script = tmp_path / "solution.py"
    sol_script.write_text("import sys\nnums = sys.stdin.read().split()\nprint(int(nums[0]) + int(nums[1]))\n")

    job = Job(
        job_id=703, user_id="e1_user", type_code="code_eval", problem_id=1, cpu_milli=1000, ram_mib=1024,
        vram_mib=0, time_limit_s=5, payload_path=str(sol_script), need_class=2, state="allocated"
    )
    execution_db.add(job)
    execution_db.commit()

    alloc_res = e3.allocate(execution_db, 703, ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=0))

    limits = ExecutionLimits(cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=5)
    summary = supervisor.execute_job(
        session=execution_db,
        job_id=703,
        allocation_id=alloc_res.allocation_id,
        limits=limits,
        payload_path=str(sol_script)
    )

    assert summary.verdict == VerdictType.ACCEPTED
    assert len(summary.test_results) == 2
    assert summary.test_results[0].verdict == VerdictType.ACCEPTED
    assert summary.test_results[1].verdict == VerdictType.ACCEPTED

def test_code_evaluation_wrong_answer(execution_db, tmp_path):
    supervisor = WorkerSupervisor()
    e3 = ResourceAllocationService()

    prob = Problem(problem_id=2, created_by="e1_user", title="P2", description="d", time_limit_ms=2000, memory_limit_mib=256)
    execution_db.add(prob)
    tc_in = tmp_path / "tc_in.txt"
    tc_in.write_text("4 4\n")
    tc_exp = tmp_path / "tc_exp.txt"
    tc_exp.write_text("8")
    tc = TestCase(problem_id=2, case_no=1, input_path=str(tc_in), expected_path=str(tc_exp))
    execution_db.add(tc)
    execution_db.commit()

    # Solution produces wrong output
    wrong_script = tmp_path / "wrong.py"
    wrong_script.write_text("print(999)\n")

    job = Job(
        job_id=704, user_id="e1_user", type_code="code_eval", problem_id=2, cpu_milli=1000, ram_mib=1024,
        vram_mib=0, time_limit_s=5, payload_path=str(wrong_script), need_class=2, state="allocated"
    )
    execution_db.add(job)
    execution_db.commit()

    alloc_res = e3.allocate(execution_db, 704, ResourceVector(cpu_milli=1000, ram_mib=1024, vram_mib=0))
    limits = ExecutionLimits(cpu_milli=1000, ram_mib=1024, vram_mib=0, time_limit_s=5)

    summary = supervisor.execute_job(
        session=execution_db,
        job_id=704,
        allocation_id=alloc_res.allocation_id,
        limits=limits,
        payload_path=str(wrong_script)
    )

    assert summary.verdict == VerdictType.WRONG_ANSWER
    assert summary.test_results[0].verdict == VerdictType.WRONG_ANSWER
