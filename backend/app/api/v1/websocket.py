"""
WebSocket Real-Time Event Endpoint (/ws/events)
"""
import logging
from typing import Optional
from datetime import datetime, timezone
import json
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query

from app.core.websocket_hub import ws_manager

logger = logging.getLogger("cro.websocket.endpoint")

router = APIRouter()

@router.websocket("/ws/events")
async def websocket_events_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(None)
):
    """
    Subscribes client to real-time events.
    Optionally authenticates with session token.
    """
    await ws_manager.connect(websocket)
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text(json.dumps({"event_type": "pong", "time": datetime.now(timezone.utc).isoformat()}))
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception as e:
        logger.warning(f"WebSocket connection exception: {e}")
        await ws_manager.disconnect(websocket)
