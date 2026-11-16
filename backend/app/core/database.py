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
from app.models.jobs import WorkloadType, LabSession
from app.models.users import User
from app.models.execution import Problem, TestCase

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
                    max_time_limit_s=300,
                    max_cpu_milli=16000,
                    max_ram_mib=32768,
                    max_vram_mib=0
                ),
                WorkloadType(
                    type_code="memory_intensive",
                    name="Memory Intensive Analytics",
                    default_need_class=3,
                    max_time_limit_s=300,
                    max_cpu_milli=8000,
                    max_ram_mib=65536,
                    max_vram_mib=0
                ),
                WorkloadType(
                    type_code="gpu_intensive",
                    name="GPU Accelerated Workload",
                    default_need_class=3,
                    max_time_limit_s=600,
                    max_cpu_milli=8000,
                    max_ram_mib=32768,
                    max_vram_mib=14745 # 16384 - 10% reserve
                ),
                WorkloadType(
                    type_code="mixed",
                    name="Heterogeneous Mixed Workload",
                    default_need_class=3,
                    max_time_limit_s=300,
                    max_cpu_milli=16000,
                    max_ram_mib=65536,
                    max_vram_mib=14745
                ),
            ]
            session.add_all(types)

        # 3. Initialize Default Users (E4)
        from app.engines.e4_monitoring.auth_service import AuthService
        user_count = session.query(User).count()
        if user_count == 0:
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
                    full_name="Sudhanv Kulkarni",
                    email="sudhanv@kletech.ac.in",
                    password_hash=AuthService.hash_password("StudentPassword123"),
                ),
            ]
            session.add_all(default_users)
            session.flush()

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

        session.commit()
