"""
Application Configuration and Environment Settings
"""
import os
from pathlib import Path
from typing import List, Optional
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent.parent.parent.parent

class Settings(BaseModel):
    PROJECT_NAME: str = os.getenv("PROJECT_NAME", "Computing Resource Allocation & Utilization Orchestration System")
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")
    DEBUG: bool = os.getenv("DEBUG", "true").lower() in ("true", "1", "yes")
    API_V1_STR: str = os.getenv("API_V1_STR", "/api")

    # Security (E4)
    SECRET_KEY: str = os.getenv("SECRET_KEY", "cro-dev-secret-key-kletech-team10-orchestration-2026")
    SESSION_EXPIRE_HOURS: int = int(os.getenv("SESSION_EXPIRE_HOURS", "24"))
    ALGORITHM: str = os.getenv("ALGORITHM", "HS256")

    # Database
    DATABASE_URL: str = os.getenv(
        "DATABASE_URL", 
        "postgresql+asyncpg://cro_user:cro_password@localhost:5432/cro_db"
    )
    DATABASE_URL_SYNC: str = os.getenv(
        "DATABASE_URL_SYNC", 
        "postgresql+psycopg2://cro_user:cro_password@localhost:5432/cro_db"
    )
    SQLITE_TEST_DB: str = os.getenv(
        "SQLITE_TEST_DB", 
        f"sqlite+aiosqlite:///{BASE_DIR}/cro_local.db"
    )
    USE_SQLITE_FALLBACK_FOR_TESTS: bool = os.getenv(
        "USE_SQLITE_FALLBACK_FOR_TESTS", "true"
    ).lower() in ("true", "1", "yes")

    # Authoritative Capacity Specification (E3) - Benchmark Configuration
    TOTAL_CPU_MILLI: int = int(os.getenv("TOTAL_CPU_MILLI", "32000")) # 32 vCPUs
    TOTAL_RAM_MIB: int = int(os.getenv("TOTAL_RAM_MIB", "131072"))     # 128 GB
    GPU_COUNT: int = int(os.getenv("GPU_COUNT", "2"))
    GPU_VRAM_MIB: int = int(os.getenv("GPU_VRAM_MIB", "16384"))       # 16 GB per GPU
    HOST_RESERVE_PERCENT: int = int(os.getenv("HOST_RESERVE_PERCENT", "10"))

    # Scheduling Parameters (E2)
    ADMISSION_CYCLE_INTERVAL_SECONDS: float = float(os.getenv("ADMISSION_CYCLE_INTERVAL_SECONDS", "0.5"))
    STARVATION_THRESHOLD_SECONDS: float = float(os.getenv("STARVATION_THRESHOLD_SECONDS", "60.0"))
    DEFAULT_SCHEDULING_POLICY: str = os.getenv("DEFAULT_SCHEDULING_POLICY", "need_based_priority")

    # Execution (E1)
    EXECUTION_BACKEND: str = os.getenv("EXECUTION_BACKEND", "subprocess")
    MAX_WORKER_PROCESSES: int = int(os.getenv("MAX_WORKER_PROCESSES", "64"))
    DEFAULT_TIME_LIMIT_SECONDS: int = int(os.getenv("DEFAULT_TIME_LIMIT_SECONDS", "5"))

    # Monitoring & Recovery (E4)
    HEARTBEAT_INTERVAL_SECONDS: float = float(os.getenv("HEARTBEAT_INTERVAL_SECONDS", "2.0"))
    LIVENESS_SWEEP_INTERVAL_SECONDS: float = float(os.getenv("LIVENESS_SWEEP_INTERVAL_SECONDS", "1.0"))
    WORKER_LOST_TIMEOUT_SECONDS: float = float(os.getenv("WORKER_LOST_TIMEOUT_SECONDS", "6.0"))
    MAX_JOB_RETRIES: int = int(os.getenv("MAX_JOB_RETRIES", "2"))
    WEBSOCKET_PUSH_INTERVAL_SECONDS: float = float(os.getenv("WEBSOCKET_PUSH_INTERVAL_SECONDS", "0.5"))

    # Storage Paths
    STORAGE_BASE_DIR: Path = BASE_DIR / "storage"
    JOBS_STORAGE_DIR: Path = BASE_DIR / "storage" / "jobs"
    PROBLEMS_STORAGE_DIR: Path = BASE_DIR / "storage" / "problems"
    LOGS_STORAGE_DIR: Path = BASE_DIR / "storage" / "logs"

    CAPACITY_MODE: str = os.getenv("CAPACITY_MODE", "real_hardware")

    # CORS
    CORS_ORIGINS: List[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "*",
    ]

settings = Settings()
