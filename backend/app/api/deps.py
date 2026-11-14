"""
API Dependencies: Database Sessions and Authentication & Authorization Guards
"""
from typing import Generator, List, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.engines.e4_monitoring.auth_service import AuthService
from app.engines.e4_monitoring.schemas import SessionUser

security_scheme = HTTPBearer(auto_error=False)
auth_service = AuthService()

def get_current_user_optional(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db)
) -> Optional[SessionUser]:
    if not credentials:
        return None
    token = credentials.credentials
    user = auth_service.validate_session(db, token)
    return user

def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db)
) -> SessionUser:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    user = auth_service.validate_session(db, token)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user

def require_role(allowed_roles: List[str]):
    def role_checker(current_user: SessionUser = Depends(get_current_user)) -> SessionUser:
        role_val = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
        if role_val not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Operation not permitted for role '{role_val}'. Required: {allowed_roles}"
            )
        return current_user
    return role_checker
