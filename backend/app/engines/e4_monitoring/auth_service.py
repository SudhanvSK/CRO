"""
E4 Authentication and Session Management Service
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
import hashlib
import secrets
import bcrypt
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.core.config import settings
from app.models.users import User, LoginSession
from app.engines.e4_monitoring.schemas import (
    UserRole,
    SessionUser,
    TokenResponse,
)

logger = logging.getLogger("cro.e4.auth")

class AuthService:
    @staticmethod
    def hash_password(password: str) -> str:
        salt = bcrypt.gensalt(rounds=10)
        return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")

    @staticmethod
    def verify_password(plain_password: str, hashed_password: str) -> bool:
        try:
            return bcrypt.checkpw(
                plain_password.encode("utf-8"), 
                hashed_password.encode("utf-8")
            )
        except Exception as e:
            logger.warning(f"Password verification error: {e}")
            return False

    @staticmethod
    def _hash_token(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def create_user(
        self, session: Session, user_id: str, role: str, full_name: str, email: str, password: str
    ) -> User:
        pw_hash = self.hash_password(password)
        user = User(
            user_id=user_id,
            role=role,
            full_name=full_name,
            email=email,
            password_hash=pw_hash,
            created_at=datetime.now(timezone.utc)
        )
        session.add(user)
        session.commit()
        return user

    def authenticate_and_create_session(
        self, session: Session, user_id: str, password: str
    ) -> Optional[TokenResponse]:
        norm_uid = (user_id or "").strip().lower()
        user = session.query(User).filter(func.lower(User.user_id) == norm_uid).first()
        if not user or not self.verify_password(password, user.password_hash):
            return None

        # Clean expired sessions for user
        now = datetime.now(timezone.utc)
        session.query(LoginSession).filter(
            LoginSession.user_id == user.user_id,
            LoginSession.expires_at < now
        ).delete()

        # Generate cryptographically secure bearer token
        raw_token = secrets.token_urlsafe(32)
        token_hash = self._hash_token(raw_token)
        expires_at = now + timedelta(hours=settings.SESSION_EXPIRE_HOURS)

        login_session = LoginSession(
            token_hash=token_hash,
            user_id=user.user_id,
            created_at=now,
            expires_at=expires_at
        )
        session.add(login_session)
        session.commit()

        return TokenResponse(
            token=raw_token,
            user_id=user.user_id,
            role=UserRole(user.role),
            full_name=user.full_name,
            expires_at=expires_at,
            faculty_id=getattr(user, "faculty_id", None),
            mobile_number=getattr(user, "mobile_number", None),
            avatar_id=getattr(user, "avatar_id", None) or "avatar-1",
        )

    def validate_session(self, session: Session, raw_token: str) -> Optional[SessionUser]:
        if not raw_token:
            return None

        token_hash = self._hash_token(raw_token)
        now = datetime.now(timezone.utc)

        login_session = session.query(LoginSession).filter(
            LoginSession.token_hash == token_hash,
            LoginSession.expires_at > now
        ).first()

        if not login_session:
            return None

        user = session.query(User).filter(User.user_id == login_session.user_id).first()
        if not user:
            return None

        return SessionUser(
            user_id=user.user_id,
            role=UserRole(user.role),
            full_name=user.full_name,
            email=user.email,
            faculty_id=getattr(user, "faculty_id", None),
            mobile_number=getattr(user, "mobile_number", None),
            avatar_id=getattr(user, "avatar_id", None) or "avatar-1",
        )

    def revoke_session(self, session: Session, raw_token: str) -> bool:
        token_hash = self._hash_token(raw_token)
        deleted = session.query(LoginSession).filter(
            LoginSession.token_hash == token_hash
        ).delete()
        session.commit()
        return deleted > 0

    @staticmethod
    def check_permission(user: SessionUser, allowed_roles: List[UserRole]) -> bool:
        return user.role in allowed_roles

auth_service = AuthService()
