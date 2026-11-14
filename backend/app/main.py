"""
Main Application Entry Point (FastAPI)
"""
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import logging

from app.core.config import settings

# Configure logging
logging.basicConfig(
    level=logging.INFO if not settings.DEBUG else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("cro.main")

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Computing Resource Allocation & Utilization Orchestration System - Team 10",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
