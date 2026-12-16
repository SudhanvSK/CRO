"""
Main Application Entry Point (FastAPI)
Binds routers, WebSocket events, and the multi-engine orchestrator.
"""
from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.database import init_db
from app.core.orchestrator import system_orchestrator
from app.api.v1 import api_v1_router
from app.api.v1.websocket import router as ws_router

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("cro.main")

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Application lifespan context:
    1. Initializes database tables & seeds authoritative resource capacity.
    2. Starts the system orchestrator background loops (admission, heartbeat, health).
    3. Gracefully terminates loops on shutdown.
    """
    try:
        import anyio
        anyio.to_thread.current_default_thread_limiter().total_tokens = 100
    except Exception:
        pass

    logger.info("Initializing database schema and authoritative seeds...")
    init_db()

    try:
        from app.core.database import SessionLocalSync
        from app.api.v1.lab_sessions import reconcile_completed_exam_sessions
        with SessionLocalSync() as db:
            closed = reconcile_completed_exam_sessions(db)
            if closed:
                logger.info(f"Closed {closed} already-completed exam evaluation(s) on startup.")
    except Exception as exc:
        logger.warning(f"Startup exam session reconciliation skipped: {exc}")

    logger.info("Starting System Orchestrator multi-engine background loops...")
    system_orchestrator.start()

    yield

    logger.info("Stopping System Orchestrator background services...")
    system_orchestrator.stop()

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Computing Resource Allocation & Utilization Orchestration System - Team 10",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# CORS Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount REST API and WebSocket routes
app.include_router(api_v1_router)
app.include_router(ws_router)

@app.get("/health", tags=["Health"])
async def health_check():
    """System health check endpoint"""
    return {
        "status": "healthy",
        "environment": settings.ENVIRONMENT,
        "project": settings.PROJECT_NAME,
        "capacity": {
            "total_cpu_milli": settings.TOTAL_CPU_MILLI,
            "total_ram_mib": settings.TOTAL_RAM_MIB,
            "gpu_count": settings.GPU_COUNT,
            "gpu_vram_mib": settings.GPU_VRAM_MIB,
            "host_reserve_percent": settings.HOST_RESERVE_PERCENT
        }
    }

@app.get("/", tags=["Root"])
async def root():
    return {
        "message": "Welcome to Computing Resource Allocation & Utilization Orchestration System API",
        "documentation": "/docs"
    }
