"""
System Information & Network Configuration API Router
Provides server identity, real hardware specs, LAN IP, and connection endpoints for clients.
"""
import os
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.hardware import hardware_detector, HostHardwareInfo
from app.core.websocket_hub import ws_manager
from app.api.deps import get_db, get_current_user
from app.engines.e4_monitoring.schemas import SessionUser, UserRole
from app.engines.e3_allocation.service import e3_service
from app.models.resources import Resource
from sqlalchemy.orm import Session

router = APIRouter(prefix="/system", tags=["System & Network"])

class SystemInfoResponse(BaseModel):
    server_name: str
    hostname: str
    lan_ip: str
    server_port: int
    environment: str
    operating_system: str
    capacity_mode: str
    server_reserve_percent: int = settings.HOST_RESERVE_PERCENT
    hardware: HostHardwareInfo
    endpoints: Dict[str, str]
    connected_clients: int
    is_server_node: bool = True

class CapacityModeRequest(BaseModel):
    mode: str = Field(..., example="real_hardware", description="'real_hardware' or 'benchmark_emulation'")

@router.get("/info", response_model=SystemInfoResponse)
def get_system_info(db: Session = Depends(get_db)):
    """
    Returns server identity, LAN IP, operating system, real hardware specs,
    active connection endpoints, and current resource mode.
    """
    hw = hardware_detector.get_hardware_info()
    port = int(os.getenv("PORT", "8000"))
    lan_ip = hw.lan_ip

    capacity_mode = os.getenv("CAPACITY_MODE", "real_hardware")

    endpoints = {
        "rest_api_base": f"http://{lan_ip}:{port}/api",
        "websocket_url": f"ws://{lan_ip}:{port}/ws/events",
        "frontend_url": f"http://{lan_ip}:3000",
        "docs_url": f"http://{lan_ip}:{port}/docs"
    }

    return SystemInfoResponse(
        server_name=settings.PROJECT_NAME,
        hostname=hw.hostname,
        lan_ip=lan_ip,
        server_port=port,
        environment=settings.ENVIRONMENT,
        operating_system=f"{hw.os_name} {hw.os_release}",
        capacity_mode=capacity_mode,
        server_reserve_percent=settings.HOST_RESERVE_PERCENT,
        hardware=hw,
        endpoints=endpoints,
        connected_clients=len(ws_manager.active_connections),
        is_server_node=True
    )

@router.get("/network")
def get_network_endpoints():
    """Returns network endpoints formatted for client configuration"""
    lan_ip = hardware_detector.get_lan_ip()
    port = int(os.getenv("PORT", "8000"))
    return {
        "server_ip": lan_ip,
        "api_url": f"http://{lan_ip}:{port}/api",
        "ws_url": f"ws://{lan_ip}:{port}/ws/events",
        "frontend_url": f"http://{lan_ip}:3000"
    }

@router.post("/capacity-mode")
def set_capacity_mode(
    req: CapacityModeRequest,
    current_user: SessionUser = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Admin-only: Switch between 'real_hardware' (detected laptop hardware)
    and 'benchmark_emulation' (32 vCPU / 128 GB spec).
    """
    if current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators may switch system capacity mode."
        )

    mode = req.mode.lower()
    if mode not in ("real_hardware", "benchmark_emulation"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mode must be 'real_hardware' or 'benchmark_emulation'"
        )

    os.environ["CAPACITY_MODE"] = mode

    # Reinitialize resource capacity in database
    from app.core.database import init_db
    init_db()

    # Broadcast capacity change
    e3_service._notify_capacity_changed()
    ws_manager.broadcast_sync("capacity_mode_changed", {"mode": mode})

    return {"message": f"Capacity mode switched to {mode}", "mode": mode}
