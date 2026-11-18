"""
Database Engine, Session Factories & Initialization
"""
import os
import math
from typing import AsyncGenerator, Generator
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker, Session
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker

from app.core.config import settings
from app.models.base import Base
from app.models.resources import Resource
from app.models.jobs import WorkloadType, LabSession, Job
from app.models.users import User, JobStateHistory
from app.models.execution import Problem, TestCase, Attempt, TestResult

# Determine connection URL based on test/dev environment
if os.getenv("TESTING") == "1" or settings.USE_SQLITE_FALLBACK_FOR_TESTS:
    sync_url = "sqlite:///./cro_local.db"
    async_url = "sqlite+aiosqlite:///./cro_local.db"
else:
    sync_url = settings.DATABASE_URL_SYNC
    async_url = settings.DATABASE_URL

# Synchronous engine (used by E3 locking logic and synchronous operations)
sync_engine = create_engine(
    sync_url,
    echo=False,
    connect_args={"check_same_thread": False} if "sqlite" in sync_url else {}
)
SessionLocalSync = sessionmaker(autocommit=False, autoflush=False, bind=sync_engine)

# Asynchronous engine
async_engine = create_async_engine(
    async_url,
    echo=False,
    connect_args={"check_same_thread": False} if "sqlite" in async_url else {}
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
    # Ensure backwards compatibility for client_ip column on existing tables
    try:
        with engine.begin() as conn:
            from sqlalchemy import text
            dialect = engine.dialect.name
            if dialect == "sqlite":
                res = conn.execute(text("PRAGMA table_info(jobs)"))
                cols = [row[1] for row in res.fetchall()]
                if "client_ip" not in cols:
                    conn.execute(text("ALTER TABLE jobs ADD COLUMN client_ip VARCHAR(64) DEFAULT '127.0.0.1'"))
    except Exception:
        pass
    with Session(engine) as session:
        # 1. Initialize Authoritative Capacity (E3)
        res_count = session.query(Resource).count()
        mode = os.getenv("CAPACITY_MODE", "real_hardware").lower()

        if res_count == 0:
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
            if not session.query(User).filter(User.user_id == du.user_id).first():
                session.add(du)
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

        # 5. Initialize Default Problem & Test Cases (E1)
        prob_count = session.query(Problem).count()
        if prob_count == 0:
            p1 = Problem(
                problem_id=1,
                created_by="faculty1",
                title="Addition of Two Numbers",
                description="Read two space-separated integers from standard input and print their sum.",
                time_limit_ms=2000,
                memory_limit_mib=256
            )
            session.add(p1)
            session.flush()

            base_storage = os.path.abspath("storage/problems/1")
            tc1 = TestCase(
                problem_id=1,
                case_no=1,
                input_path=os.path.join(base_storage, "case1_in.txt"),
                expected_path=os.path.join(base_storage, "case1_out.txt"),
                is_sample=True
            )
            tc2 = TestCase(
                problem_id=1,
                case_no=2,
                input_path=os.path.join(base_storage, "case2_in.txt"),
                expected_path=os.path.join(base_storage, "case2_out.txt"),
                is_sample=False
            )
            session.add_all([tc1, tc2])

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
