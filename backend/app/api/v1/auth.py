"""
Authentication API Router (E4)
Endpoints:
- POST /api/auth/login
- POST /api/auth/logout
- GET  /api/auth/me
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, security_scheme
from app.engines.e4_monitoring.auth_service import auth_service
from app.engines.e4_monitoring.schemas import SessionUser

router = APIRouter(prefix="/auth", tags=["Authentication"])

class LoginRequest(BaseModel):
    user_id: str
    password: str

class LoginResponse(BaseModel):
    token: str
    user_id: str
    role: str
    full_name: str
    expires_at: datetime

class UserProfileResponse(BaseModel):
    user_id: str
    role: str
    full_name: str
    email: str

@router.post("/login", response_model=LoginResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    """Authenticates credentials and issues a secure bearer token"""
    token_resp = auth_service.authenticate_and_create_session(
        session=db,
        user_id=req.user_id,
        password=req.password
    )
    if not token_resp:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID or password"
        )
    return LoginResponse(
        token=token_resp.token,
        user_id=token_resp.user_id,
        role=token_resp.role.value if hasattr(token_resp.role, "value") else str(token_resp.role),
        full_name=token_resp.full_name,
        expires_at=token_resp.expires_at
    )

@router.post("/logout")
def logout(
    credentials=Depends(security_scheme),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user)
):
    """Revokes the current session token"""
    if credentials:
        auth_service.revoke_session(db, credentials.credentials)
    return {"status": "success", "message": "Logged out successfully"}

@router.get("/me", response_model=UserProfileResponse)
def get_me(current_user: SessionUser = Depends(get_current_user)):
    """Returns profile and role of the authenticated session"""
    return UserProfileResponse(
        user_id=current_user.user_id,
        role=current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
        full_name=current_user.full_name,
        email=current_user.email
    )
