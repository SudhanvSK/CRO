"""
Database Engine, Session Factories & Initialization
"""
import os
import math
from typing import AsyncGenerator, Generator
from sqlalchemy import create_engine, select, event
from sqlalchemy.orm import sessionmaker, Session
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker

from app.core.config import settings
from app.models.base import Base
from app.models.resources import Resource
from app.models.jobs import (
    WorkloadType,
    LabSession,
    LabSessionProblem,
    LabSessionStudent,
    StudentEvaluation,
    Job,
)
from app.models.users import User, JobStateHistory, WorkerLiveness, OtpVerification, FacultyStudent
from app.models.execution import Problem, TestCase, Attempt, TestResult

# Determine connection URL based on test/dev environment
if os.getenv("TESTING") == "1" or settings.USE_SQLITE_FALLBACK_FOR_TESTS:
    sync_url = "sqlite:///./cro_local.db"
    async_url = "sqlite+aiosqlite:///./cro_local.db"
else:
    sync_url = settings.DATABASE_URL_SYNC
    async_url = settings.DATABASE_URL

# Synchronous engine (used by E3 locking logic and synchronous operations)
_pool_kwargs = (
    {"pool_size": 60, "max_overflow": 60, "pool_timeout": 60, "pool_pre_ping": True}
    if ":memory:" not in sync_url
    else {}
)
sync_engine = create_engine(
    sync_url,
    echo=False,
    connect_args={"check_same_thread": False, "timeout": 30} if "sqlite" in sync_url else {},
    **_pool_kwargs,
)

if "sqlite" in sync_url:
    @event.listens_for(sync_engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        try:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA busy_timeout=30000")
            cursor.close()
        except Exception:
            pass

SessionLocalSync = sessionmaker(autocommit=False, autoflush=False, bind=sync_engine)

# Asynchronous engine
async_engine = create_async_engine(
    async_url,
    echo=False,
    connect_args={"check_same_thread": False, "timeout": 30} if "sqlite" in async_url else {}
)
AsyncSessionLocal = async_sessionmaker(
    bind=async_engine, 
    class_=AsyncSession, 
    expire_on_commit=False
)

def get_db() -> Generator[Session, None, None]:
    """Dependency for synchronous database session"""
    db = SessionLocalSync()
    try:
        yield db
    finally:
        db.close()

async def get_async_db() -> AsyncGenerator[AsyncSession, None]:
    """Dependency for asynchronous database session"""
    async with AsyncSessionLocal() as session:
        yield session

def init_db(engine=sync_engine):
    """
    Creates all tables and seeds authoritative resource rows and workload types if not present.
    """
    Base.metadata.create_all(bind=engine)
    # Ensure backwards compatibility for schema changes on existing tables
    try:
        with engine.begin() as conn:
            from sqlalchemy import text
            dialect = engine.dialect.name
            if dialect == "sqlite":
                res = conn.execute(text("PRAGMA table_info(jobs)"))
                cols = [row[1] for row in res.fetchall()]
                if "client_ip" not in cols:
                    conn.execute(text("ALTER TABLE jobs ADD COLUMN client_ip VARCHAR(64) DEFAULT '127.0.0.1'"))
                
                res_ls = conn.execute(text("PRAGMA table_info(lab_sessions)"))
                cols_ls = [row[1] for row in res_ls.fetchall()]
                if "cpu_milli" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN cpu_milli INTEGER DEFAULT 2000"))
                if "ram_mib" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN ram_mib INTEGER DEFAULT 2048"))
                if "per_job_cpu_milli" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN per_job_cpu_milli INTEGER DEFAULT 500"))
                if "per_job_ram_mib" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN per_job_ram_mib INTEGER DEFAULT 256"))
                if "vram_mib" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN vram_mib INTEGER DEFAULT 0"))
                if "per_job_vram_mib" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN per_job_vram_mib INTEGER DEFAULT 0"))
                if "max_tab_switches" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN max_tab_switches INTEGER DEFAULT 3"))
                if "target_scope" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN target_scope VARCHAR(24) DEFAULT 'all_mapped'"))
                if "allow_public_cases_after_end" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN allow_public_cases_after_end BOOLEAN DEFAULT 1"))
                if "description" not in cols_ls:
                    conn.execute(text("ALTER TABLE lab_sessions ADD COLUMN description TEXT"))

                res_u = conn.execute(text("PRAGMA table_info(users)"))
                cols_u = [row[1] for row in res_u.fetchall()]
                if "mobile_number" not in cols_u:
                    conn.execute(text("ALTER TABLE users ADD COLUMN mobile_number VARCHAR(20)"))
                if "mobile_verified" not in cols_u:
                    conn.execute(text("ALTER TABLE users ADD COLUMN mobile_verified BOOLEAN DEFAULT 0"))
                if "faculty_id" not in cols_u:
                    conn.execute(text("ALTER TABLE users ADD COLUMN faculty_id VARCHAR(64)"))
                if "avatar_id" not in cols_u:
                    conn.execute(text("ALTER TABLE users ADD COLUMN avatar_id VARCHAR(64) DEFAULT 'avatar-1'"))
    except Exception:
        pass
    with Session(engine) as session:
        # 1. Initialize / Sync Authoritative Capacity (E3)
        res_rows = session.query(Resource).all()
        res_count = len(res_rows)
        mode = os.getenv("CAPACITY_MODE", "real_hardware").lower()

        if mode == "real_hardware":
            from app.core.hardware import hardware_detector
            hw = hardware_detector.get_hardware_info()
            cpu_total = hw.total_cpu_milli
            ram_total = hw.total_ram_mib
            gpus = hw.gpus
        else:
            cpu_total = settings.TOTAL_CPU_MILLI
            ram_total = settings.TOTAL_RAM_MIB
            from app.core.hardware import GPUDeviceInfo
            gpus = [
                GPUDeviceInfo(index=i, model=f"NVIDIA GPU {i} (Emulated)", total_vram_mib=settings.GPU_VRAM_MIB, free_vram_mib=settings.GPU_VRAM_MIB)
                for i in range(settings.GPU_COUNT)
            ]

        cpu_reserved = math.ceil(cpu_total * (settings.HOST_RESERVE_PERCENT / 100))
        ram_reserved = math.ceil(ram_total * (settings.HOST_RESERVE_PERCENT / 100))

        if res_count == 0:
            resources_to_seed = [
                Resource(
                    resource_id=1, 
                    kind="cpu", 
                    gpu_index=None, 
                    total=cpu_total, 
                    reserved=cpu_reserved, 
                    allocated=0
                ),
                Resource(
                    resource_id=2, 
                    kind="ram", 
                    gpu_index=None, 
                    total=ram_total, 
                    reserved=ram_reserved, 
                    allocated=0
                ),
            ]
            for g in gpus:
                gpu_res = math.ceil(g.total_vram_mib * (settings.HOST_RESERVE_PERCENT / 100))
                resources_to_seed.append(
                    Resource(
                        resource_id=3 + g.index, 
                        kind="vram", 
                        gpu_index=g.index, 
                        total=g.total_vram_mib, 
                        reserved=gpu_res, 
                        allocated=0
                    )
                )
            session.add_all(resources_to_seed)
        elif ":memory:" not in str(engine.url):
            # Keep live host resources synchronized with actual hardware in real_hardware mode
            # (or benchmark emulation totals) and remove phantom GPU rows when host has 0 GPUs.
            for r in res_rows:
                if r.kind == "cpu":
                    r.total = cpu_total
                    r.reserved = cpu_reserved
                elif r.kind == "ram":
                    r.total = ram_total
                    r.reserved = ram_reserved
            if not gpus:
                vram_ids = [r.resource_id for r in res_rows if r.kind == "vram"]
                if vram_ids:
                    from app.models.resources import AllocationItem
                    session.query(AllocationItem).filter(AllocationItem.resource_id.in_(vram_ids)).delete(synchronize_session=False)
                    session.query(Resource).filter(Resource.resource_id.in_(vram_ids)).delete(synchronize_session=False)
            else:
                existing_gpu_indices = {r.gpu_index for r in res_rows if r.kind == "vram"}
                for g in gpus:
                    gpu_res = math.ceil(g.total_vram_mib * (settings.HOST_RESERVE_PERCENT / 100))
                    if g.index not in existing_gpu_indices:
                        session.add(
                            Resource(
                                resource_id=3 + g.index,
                                kind="vram",
                                gpu_index=g.index,
                                total=g.total_vram_mib,
                                reserved=gpu_res,
                                allocated=0,
                            )
                        )
            session.commit()

        # 2. Initialize Workload Types (E2)
        wt_count = session.query(WorkloadType).count()
        if wt_count == 0:
            types = [
                WorkloadType(
                    type_code="code_eval",
                    name="Code Evaluation",
                    default_need_class=2,
                    max_time_limit_s=30,
                    max_cpu_milli=4000,
                    max_ram_mib=4096,
                    max_vram_mib=0
                ),
                WorkloadType(
                    type_code="cpu_intensive",
                    name="CPU Intensive Compute",
                    default_need_class=3,
                    max_time_limit_s=1800,
                    max_cpu_milli=16000,
                    max_ram_mib=32768,
                    max_vram_mib=0
                ),
                WorkloadType(
                    type_code="memory_intensive",
                    name="Memory Intensive Analytics",
                    default_need_class=3,
                    max_time_limit_s=1800,
                    max_cpu_milli=8000,
                    max_ram_mib=65536,
                    max_vram_mib=0
                ),
                WorkloadType(
                    type_code="gpu_intensive",
                    name="GPU Accelerated Workload",
                    default_need_class=3,
                    max_time_limit_s=1800,
                    max_cpu_milli=8000,
                    max_ram_mib=32768,
                    max_vram_mib=14745 # 16384 - 10% reserve
                ),
                WorkloadType(
                    type_code="mixed",
                    name="Heterogeneous Mixed Workload",
                    default_need_class=3,
                    max_time_limit_s=1800,
                    max_cpu_milli=16000,
                    max_ram_mib=65536,
                    max_vram_mib=14745
                ),
            ]
            session.add_all(types)

        # 3. Initialize Default Users (E4)
        from app.engines.e4_monitoring.auth_service import AuthService
        default_users = [
            User(
                user_id="admin",
                role="admin",
                full_name="System Administrator",
                email="admin@kletech.ac.in",
                password_hash=AuthService.hash_password("AdminPassword123"),
            ),
            User(
                user_id="faculty1",
                role="faculty",
                full_name="Prof. Rajesh Sharma",
                email="faculty@kletech.ac.in",
                password_hash=AuthService.hash_password("FacultyPassword123"),
            ),
            User(
                user_id="01FE24BCS114",
                role="student",
                full_name="Sudhanv Kulkarni (Student A)",
                email="sudhanv@kletech.ac.in",
                password_hash=AuthService.hash_password("StudentPassword123"),
            ),
            User(
                user_id="01FE24BCS034",
                role="student",
                full_name="Student B",
                email="studentB@kletech.ac.in",
                password_hash=AuthService.hash_password("StudentPassword123"),
            ),
            User(
                user_id="01FE24BCS005",
                role="student",
                full_name="Sagar Narasannavar (Student C)",
                email="sagar@kletech.ac.in",
                password_hash=AuthService.hash_password("StudentPassword123"),
            ),
        ]
        for du in default_users:
            existing_du = session.query(User).filter(User.user_id == du.user_id).first()
            if not existing_du:
                if du.role == "student":
                    du.faculty_id = "faculty1"
                session.add(du)
            elif existing_du.role == "student" and not existing_du.faculty_id:
                existing_du.faculty_id = "faculty1"
        session.commit()

        # Sync existing student.faculty_id assignments into many-to-many faculty_students join table
        mapped_students = session.query(User).filter(User.role == "student", User.faculty_id.isnot(None)).all()
        for stu in mapped_students:
            if not stu.faculty_id:
                continue
            exists_link = session.query(FacultyStudent).filter(
                FacultyStudent.faculty_id == stu.faculty_id,
                FacultyStudent.student_id == stu.user_id,
            ).first()
            if not exists_link:
                session.add(FacultyStudent(faculty_id=stu.faculty_id, student_id=stu.user_id))
        session.commit()

        # 4. Initialize Default Lab Session (E2)
        lab_count = session.query(LabSession).count()
        if lab_count == 0:
            from datetime import timezone, timedelta
            from datetime import datetime as dt
            now = dt.now(timezone.utc)
            session.add(
                LabSession(
                    lab_session_id=1,
                    faculty_id="faculty1",
                    title="CS201 Data Structures Exam",
                    kind="exam",
                    opens_at=now - timedelta(hours=2),
                    closes_at=now + timedelta(hours=24)
                )
            )

        # 5. Initialize Default Problems & Test Cases (E1) - 10 Standard Problems
        from pathlib import Path
        storage_root = Path("storage/problems").resolve()
        storage_root.mkdir(parents=True, exist_ok=True)

        standard_problems = [
            {
                "problem_id": 1,
                "title": "Addition of Two Numbers",
                "description": "Read two space-separated integers from standard input and print their sum.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("4 7", "11"), ("150 350", "500"), ("22 3", "25")]
            },
            {
                "problem_id": 2,
                "title": "Maximum of Three Numbers",
                "description": "Read three space-separated integers from standard input and print the maximum value.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("3 7 5", "7"), ("100 25 80", "100"), ("-5 -1 -9", "-1")]
            },
            {
                "problem_id": 3,
                "title": "Check Even or Odd",
                "description": "Read a single integer from standard input. Print 'Even' if it is divisible by 2, otherwise print 'Odd'.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("4", "Even"), ("7", "Odd"), ("0", "Even")]
            },
            {
                "problem_id": 4,
                "title": "Factorial of a Number",
                "description": "Read a non-negative integer N (0 <= N <= 12) from standard input and print its factorial (N!).",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("5", "120"), ("0", "1"), ("4", "24")]
            },
            {
                "problem_id": 5,
                "title": "Reverse a String",
                "description": "Read a single word string from standard input and print the reversed string.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("hello", "olleh"), ("orchestrator", "rotartsehcro"), ("radar", "radar")]
            },
            {
                "problem_id": 6,
                "title": "Sum of Digits",
                "description": "Read a positive integer from standard input and print the sum of its decimal digits.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("1234", "10"), ("99", "18"), ("505", "10")]
            },
            {
                "problem_id": 7,
                "title": "Palindrome Number Checker",
                "description": "Read an integer from standard input. Print 'true' if the integer reads the same forwards and backwards, else 'false'.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("121", "true"), ("123", "false"), ("1221", "true")]
            },
            {
                "problem_id": 8,
                "title": "Count Vowels in a Word",
                "description": "Read a single lowercase word from standard input and print the count of vowels (a, e, i, o, u).",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("apple", "2"), ("rhythm", "0"), ("education", "5")]
            },
            {
                "problem_id": 9,
                "title": "Multiplication Table (First 5 Multiples)",
                "description": "Read an integer N from standard input and print its first 5 multiples (N*1 to N*5) separated by a space.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("3", "3 6 9 12 15"), ("7", "7 14 21 28 35"), ("10", "10 20 30 40 50")]
            },
            {
                "problem_id": 10,
                "title": "Leap Year Checker",
                "description": "Read a calendar year as an integer from standard input. Print 'Leap Year' if it is a leap year, otherwise print 'Not a Leap Year'.",
                "time_limit_ms": 2000,
                "memory_limit_mib": 256,
                "cases": [("2024", "Leap Year"), ("1900", "Not a Leap Year"), ("2000", "Leap Year")]
            },
        ]

        for pdata in standard_problems:
            pid = pdata["problem_id"]
            prob_dir = storage_root / str(pid)
            prob_dir.mkdir(parents=True, exist_ok=True)

            prob = session.query(Problem).filter(Problem.problem_id == pid).first()
            if not prob:
                prob = Problem(
                    problem_id=pid,
                    created_by="faculty1",
                    title=pdata["title"],
                    description=pdata["description"],
                    time_limit_ms=pdata["time_limit_ms"],
                    memory_limit_mib=pdata["memory_limit_mib"]
                )
                session.add(prob)
                session.flush()

            for idx, (inp, out) in enumerate(pdata["cases"], start=1):
                in_path = prob_dir / f"case{idx}_in.txt"
                out_path = prob_dir / f"case{idx}_out.txt"
                if not in_path.exists():
                    in_path.write_text(inp.strip() + "\n", encoding="utf-8")
                if not out_path.exists():
                    out_path.write_text(out.strip() + "\n", encoding="utf-8")

                tc = session.query(TestCase).filter(
                    TestCase.problem_id == pid,
                    TestCase.case_no == idx
                ).first()
                if not tc:
                    tc = TestCase(
                        problem_id=pid,
                        case_no=idx,
                        input_path=str(in_path.resolve()),
                        expected_path=str(out_path.resolve()),
                        is_sample=(idx == 1)
                    )
                    session.add(tc)

        session.flush()
        # Ensure seeded lab sessions (e.g. session #1) have at least default problems if none assigned
        existing_sessions = session.query(LabSession).all()
        for ls in existing_sessions:
            prob_links = session.query(LabSessionProblem).filter(
                LabSessionProblem.lab_session_id == ls.lab_session_id
            ).count()
            if prob_links == 0:
                for order_idx, pid in enumerate([1, 2, 3], start=1):
                    if session.query(Problem).filter(Problem.problem_id == pid).first():
                        session.add(
                            LabSessionProblem(
                                lab_session_id=ls.lab_session_id,
                                problem_id=pid,
                                problem_order=order_idx,
                                max_score=100,
                            )
                        )

        # 6. Ensure Demonstration Workloads for Student B & Student C
        from datetime import datetime as dt, timezone, timedelta
        now = dt.now(timezone.utc)
        
        # Student B sample job (Compute intensive)
        job_b = session.query(Job).filter(Job.user_id == "01FE24BCS034").first()
        if not job_b:
            jb = Job(
                user_id="01FE24BCS034",
                type_code="cpu_intensive",
                cpu_milli=2000,
                ram_mib=1024,
                vram_mib=0,
                time_limit_s=10,
                payload_path="storage/submissions/01FE24BCS034/demo_compute.py",
                need_class=3,
                state="completed",
                client_ip="192.168.29.52",
                submitted_at=now - timedelta(minutes=15),
                updated_at=now - timedelta(minutes=14)
            )
            session.add(jb)
            session.flush()
            att_b = Attempt(
                job_id=jb.job_id,
                attempt_no=1,
                sandbox_name="sandbox_b_demo",
                started_at=now - timedelta(minutes=15),
                ended_at=now - timedelta(minutes=14, seconds=50),
                end_reason="completed",
                verdict="Completed (Exit 0)"
            )
            session.add(att_b)
            session.add(JobStateHistory(
                job_id=jb.job_id,
                from_state="START",
                to_state="queued",
                actor="system:e2",
                reason="Workload submitted by Student B",
                at=now - timedelta(minutes=15)
            ))
            session.add(JobStateHistory(
                job_id=jb.job_id,
                from_state="queued",
                to_state="completed",
                actor="system:e1",
                reason="Compute task completed cleanly",
                at=now - timedelta(minutes=14)
            ))

        # Student C sample job (Code evaluation)
        job_c = session.query(Job).filter(Job.user_id == "01FE24BCS005").first()
        if not job_c:
            jc = Job(
                user_id="01FE24BCS005",
                type_code="code_eval",
                problem_id=1,
                cpu_milli=1000,
                ram_mib=512,
                vram_mib=0,
                time_limit_s=5,
                payload_path="storage/submissions/01FE24BCS005/demo_code.c",
                need_class=2,
                state="completed",
                client_ip="192.168.29.53",
                submitted_at=now - timedelta(minutes=30),
                updated_at=now - timedelta(minutes=29)
            )
            session.add(jc)
            session.flush()
            att_c = Attempt(
                job_id=jc.job_id,
                attempt_no=1,
                sandbox_name="sandbox_c_demo",
                started_at=now - timedelta(minutes=30),
                ended_at=now - timedelta(minutes=29, seconds=58),
                end_reason="completed",
                verdict="Accepted"
            )
            session.add(att_c)
            session.flush()
            session.add_all([
                TestResult(attempt_id=att_c.attempt_id, case_no=1, verdict="Accepted", time_ms=14, memory_kib=1850),
                TestResult(attempt_id=att_c.attempt_id, case_no=2, verdict="Accepted", time_ms=18, memory_kib=1890)
            ])
            session.add(JobStateHistory(
                job_id=jc.job_id,
                from_state="START",
                to_state="queued",
                actor="system:e2",
                reason="Exam submission for Problem #1",
                at=now - timedelta(minutes=30)
            ))
            session.add(JobStateHistory(
                job_id=jc.job_id,
                from_state="queued",
                to_state="completed",
                actor="system:e1",
                reason="All test cases passed (2/2)",
                at=now - timedelta(minutes=29)
            ))

        # 7. Clean orphaned active jobs on startup (prevents phantom stuck queued/allocated/running jobs from previous server runs)
        stuck_active = session.query(Job).filter(
            Job.state.in_(["queued", "admitted", "allocated", "running"]),
            Job.submitted_at < (now - timedelta(minutes=3))
        ).all()
        for sj in stuck_active:
            old_st = sj.state
            sj.state = "cancelled"
            session.add(JobStateHistory(
                job_id=sj.job_id,
                from_state=old_st,
                to_state="cancelled",
                actor="system:startup_guard",
                reason=f"Cleaned stale {old_st} job from previous server session",
                at=now
            ))
            # Safely release allocations if any were committed
            try:
                from app.engines.e3_allocation.service import e3_service
                e3_service.release(session, sj.job_id)
            except Exception:
                pass

        # Clean orphan worker_liveness entries whose attempt_ids no longer exist in attempts table
        try:
            valid_attempt_ids = set([r[0] for r in session.query(Attempt.attempt_id).all()])
            all_liveness = session.query(WorkerLiveness).all()
            for wl in all_liveness:
                if wl.attempt_id not in valid_attempt_ids:
                    session.delete(wl)
        except Exception:
            pass

        session.commit()

        # Reconcile & repair resource allocated amounts so capacity counter is strictly 0-drift
        try:
            from app.engines.e3_allocation.service import e3_service
            e3_service.repair_drift(session)
        except Exception:
            pass
