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
from app.models.jobs import WorkloadType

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
    with Session(engine) as session:
        # 1. Initialize Authoritative Capacity (E3)
        res_count = session.query(Resource).count()
        if res_count == 0:
            # 10% reserve bounds: reserved >= ceil(total * 0.10)
            cpu_total = settings.TOTAL_CPU_MILLI
            cpu_reserved = math.ceil(cpu_total * (settings.HOST_RESERVE_PERCENT / 100))

            ram_total = settings.TOTAL_RAM_MIB
            ram_reserved = math.ceil(ram_total * (settings.HOST_RESERVE_PERCENT / 100))

            gpu_total = settings.GPU_VRAM_MIB
            gpu_reserved = math.ceil(gpu_total * (settings.HOST_RESERVE_PERCENT / 100))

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
            for g_idx in range(settings.GPU_COUNT):
                resources_to_seed.append(
                    Resource(
                        resource_id=3 + g_idx, 
                        kind="vram", 
                        gpu_index=g_idx, 
                        total=gpu_total, 
                        reserved=gpu_reserved, 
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

        session.commit()
