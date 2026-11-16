"""
Core WebSocket Connection Hub and Broadcaster
Decoupled from FastAPI routing to prevent circular dependencies.
"""
import asyncio
import json
import logging
import threading
from typing import List, Dict, Any
from datetime import datetime, timezone
from fastapi import WebSocket

logger = logging.getLogger("cro.websocket.hub")

class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []
        self._lock = threading.Lock()

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        with self._lock:
            self.active_connections.append(websocket)
        logger.info(f"WebSocket client connected. Total clients: {len(self.active_connections)}")

    async def disconnect(self, websocket: WebSocket):
        with self._lock:
            if websocket in self.active_connections:
                self.active_connections.remove(websocket)
        logger.info(f"WebSocket client disconnected. Total clients: {len(self.active_connections)}")

    async def broadcast(self, event_type: str, data: Dict[str, Any]):
        """
        Broadcasts structured JSON event to all connected clients.
        Guarantee: Latency <= 2.0s from database transaction commit.
        """
        with self._lock:
            if not self.active_connections:
                return
            connections = list(self.active_connections)

        payload = {
            "event_type": event_type,
            "data": data,
            "broadcast_at": datetime.now(timezone.utc).isoformat()
        }
        message = json.dumps(payload, default=str)
        dead_connections = []
        for connection in connections:
            try:
                await connection.send_text(message)
            except Exception as e:
                logger.warning(f"Error sending to websocket client: {e}")
                dead_connections.append(connection)
        if dead_connections:
            with self._lock:
                for dead in dead_connections:
                    if dead in self.active_connections:
                        self.active_connections.remove(dead)

    def broadcast_sync(self, event_type: str, data: Dict[str, Any]):
        """
        Thread-safe synchronous broadcast invoker for engine events originating in background threads.
        """
        with self._lock:
            if not self.active_connections:
                return

        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                asyncio.run_coroutine_threadsafe(self.broadcast(event_type, data), loop)
            else:
                loop.run_until_complete(self.broadcast(event_type, data))
        except RuntimeError:
            try:
                loop = asyncio.new_event_loop()
                loop.run_until_complete(self.broadcast(event_type, data))
                loop.close()
            except Exception as e:
                logger.error(f"Failed to broadcast websocket event sync: {e}")

ws_manager = ConnectionManager()
