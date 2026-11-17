"""
API v1 Router Aggregator
"""
from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.resources import router as resources_router
from app.api.v1.queue import router as queue_router
from app.api.v1.admin import router as admin_router
from app.api.v1.problems import router as problems_router
from app.api.v1.lab_sessions import router as lab_sessions_router
from app.api.v1.system import router as system_router
from app.api.v1.users import router as users_router
from app.api.v1.websocket import router as ws_router

api_v1_router = APIRouter(prefix="/api")

api_v1_router.include_router(auth_router)
api_v1_router.include_router(jobs_router)
api_v1_router.include_router(resources_router)
api_v1_router.include_router(queue_router)
api_v1_router.include_router(admin_router)
api_v1_router.include_router(problems_router)
api_v1_router.include_router(lab_sessions_router)
api_v1_router.include_router(system_router)
api_v1_router.include_router(users_router)
