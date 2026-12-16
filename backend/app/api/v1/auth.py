"""
Authentication, Student Self-Registration & Profile Settings API Router (E4)
Endpoints:
- POST /api/auth/login       (case-insensitive User ID)
- POST /api/auth/signup      (student-only self registration, no OTP required)
- GET  /api/auth/me
- PUT  /api/auth/profile     (edit own full_name, email, avatar_id, password; USN/ID immutable)
- POST /api/auth/logout
- GET  /api/auth/faculty-list
"""
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user, security_scheme
from app.engines.e4_monitoring.auth_service import AuthService, auth_service
from app.engines.e4_monitoring.schemas import SessionUser
from app.models.users import User

router = APIRouter(prefix="/auth", tags=["Authentication"])

ALLOWED_AVATARS = {
    "avatar-1", "avatar-2", "avatar-3", "avatar-4",
    "avatar-5", "avatar-6", "avatar-7", "avatar-8",
}


class LoginRequest(BaseModel):
    user_id: str
    password: str


class LoginResponse(BaseModel):
    token: str
    user_id: str
    role: str
    full_name: str
    email: Optional[str] = None
    faculty_id: Optional[str] = None
    mobile_number: Optional[str] = None
    avatar_id: str = "avatar-1"
    expires_at: datetime


class UserProfileResponse(BaseModel):
    user_id: str
    role: str
    full_name: str
    email: str
    faculty_id: Optional[str] = None
    mobile_number: Optional[str] = None
    avatar_id: str = "avatar-1"


class FacultyOption(BaseModel):
    user_id: str
    full_name: str
    email: str


class SignupRequest(BaseModel):
    user_id: str = Field(..., min_length=3, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=128)
    email: str = Field(..., min_length=3, max_length=128)
    password: str = Field(..., min_length=6, max_length=128)
    avatar_id: Optional[str] = Field("avatar-1", max_length=64)


class UpdateProfileRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=128)
    email: Optional[str] = Field(None, min_length=3, max_length=128)
    avatar_id: Optional[str] = Field(None, max_length=64)
    new_password: Optional[str] = Field(None, min_length=6, max_length=128)


@router.post("/login", response_model=LoginResponse)
def login(req: LoginRequest, db: Session = Depends(get_db)):
    """Authenticates credentials (case-insensitive User ID) and issues a bearer token."""
    token_resp = auth_service.authenticate_and_create_session(
        session=db,
        user_id=req.user_id.strip(),
        password=req.password,
    )
    if not token_resp:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID or password",
        )
    user_row = db.query(User).filter(User.user_id == token_resp.user_id).first()
    return LoginResponse(
        token=token_resp.token,
        user_id=token_resp.user_id,
        role=token_resp.role.value if hasattr(token_resp.role, "value") else str(token_resp.role),
        full_name=token_resp.full_name,
        email=user_row.email if user_row else None,
        faculty_id=token_resp.faculty_id,
        mobile_number=token_resp.mobile_number,
        avatar_id=(user_row.avatar_id if user_row and user_row.avatar_id else "avatar-1"),
        expires_at=token_resp.expires_at,
    )


@router.get("/faculty-list", response_model=List[FacultyOption])
def get_faculty_list(db: Session = Depends(get_db)):
    """Returns faculty list for admin/roster reference."""
    faculties = db.query(User).filter(User.role == "faculty").order_by(User.full_name.asc()).all()
    return [
        FacultyOption(user_id=f.user_id, full_name=f.full_name, email=f.email)
        for f in faculties
    ]


@router.post("/signup", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
def student_signup(req: SignupRequest, db: Session = Depends(get_db)):
    """Registers a new student account (student role only, faculty accounts are admin-created) and logs in."""
    raw_id = req.user_id.strip()
    canonical_id = raw_id.upper()
    email = req.email.strip().lower()
    full_name = req.full_name.strip()

    if raw_id.lower() in ("admin", "all", "system", "faculty", "faculty1"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reserved User ID")

    existing_uid = db.query(User).filter(func.lower(User.user_id) == canonical_id.lower()).first()
    if existing_uid:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"USN / User ID '{existing_uid.user_id}' is already registered. Please sign in instead.",
        )

    if db.query(User).filter(func.lower(User.email) == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Email '{email}' is already registered.",
        )

    chosen_avatar = req.avatar_id if req.avatar_id in ALLOWED_AVATARS else "avatar-1"
    new_student = User(
        user_id=canonical_id,
        role="student",
        full_name=full_name,
        email=email,
        avatar_id=chosen_avatar,
        faculty_id=None,
        mobile_verified=False,
        password_hash=AuthService.hash_password(req.password),
    )
    db.add(new_student)
    db.commit()

    token_resp = auth_service.authenticate_and_create_session(
        session=db,
        user_id=canonical_id,
        password=req.password,
    )
    if not token_resp:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Signup succeeded but login failed")

    return LoginResponse(
        token=token_resp.token,
        user_id=token_resp.user_id,
        role=token_resp.role.value if hasattr(token_resp.role, "value") else str(token_resp.role),
        full_name=token_resp.full_name,
        email=email,
        faculty_id=token_resp.faculty_id,
        mobile_number=token_resp.mobile_number,
        avatar_id=chosen_avatar,
        expires_at=token_resp.expires_at,
    )


@router.put("/profile", response_model=UserProfileResponse)
def update_own_profile(
    req: UpdateProfileRequest,
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
):
    """Allows Faculty & Students to edit display name, email, preloaded avatar, or password. User ID (USN) stays immutable."""
    user = db.query(User).filter(User.user_id == current_user.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if req.full_name is not None and req.full_name.strip():
        user.full_name = req.full_name.strip()
    if req.email is not None and req.email.strip():
        new_email = req.email.strip().lower()
        conflict = db.query(User).filter(func.lower(User.email) == new_email, User.user_id != user.user_id).first()
        if conflict:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email address is already in use")
        user.email = new_email
    if req.avatar_id is not None:
        if req.avatar_id not in ALLOWED_AVATARS:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported avatar selection")
        user.avatar_id = req.avatar_id
    if req.new_password is not None and req.new_password.strip():
        user.password_hash = AuthService.hash_password(req.new_password.strip())

    db.commit()
    db.refresh(user)

    return UserProfileResponse(
        user_id=user.user_id,
        role=user.role,
        full_name=user.full_name,
        email=user.email,
        faculty_id=user.faculty_id,
        mobile_number=user.mobile_number,
        avatar_id=user.avatar_id or "avatar-1",
    )


@router.post("/logout")
def logout(
    credentials=Depends(security_scheme),
    db: Session = Depends(get_db),
    current_user: SessionUser = Depends(get_current_user),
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
        email=current_user.email,
        faculty_id=current_user.faculty_id,
        mobile_number=current_user.mobile_number,
        avatar_id=getattr(current_user, "avatar_id", None) or "avatar-1",
    )
