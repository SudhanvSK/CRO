"""
E4 Job Monitoring, Identity & Session Models
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
from datetime import datetime, timezone
from typing import Optional, List
from sqlalchemy import (
    Integer, String, BigInteger, DateTime, CheckConstraint, 
    ForeignKey, Index, Boolean
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base

class User(Base):
    """
    User accounts for Students, Faculty, and System Administrators.
    """
    __tablename__ = "users"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True) # e.g. '01FE24BCS114'
    role: Mapped[str] = mapped_column(String(16), nullable=False) # 'student', 'faculty', 'admin'
    full_name: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    mobile_number: Mapped[Optional[str]] = mapped_column(String(20), nullable=True, index=True)
    mobile_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    faculty_id: Mapped[Optional[str]] = mapped_column(
        String(64), ForeignKey("users.user_id", ondelete="SET NULL"), nullable=True, index=True
    )
    avatar_id: Mapped[str] = mapped_column(String(64), default="avatar-1", nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )

    __table_args__ = (
        CheckConstraint("role IN ('student', 'faculty', 'admin')", name="chk_user_role"),
    )

    sessions: Mapped[List["LoginSession"]] = relationship("LoginSession", back_populates="user")
    jobs: Mapped[List["Job"]] = relationship("Job", back_populates="user")


class LoginSession(Base):
    """
    Active user login sessions keyed by hashed bearer tokens.
    """
    __tablename__ = "login_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.user_id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    user: Mapped["User"] = relationship("User", back_populates="sessions")


class JobStateHistory(Base):
    """
    Append-only immutable audit trail of job state transitions.
    """
    __tablename__ = "job_state_history"

    event_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("jobs.job_id", ondelete="RESTRICT"), 
        nullable=False
    )
    from_state: Mapped[str] = mapped_column(String(20), nullable=False)
    to_state: Mapped[str] = mapped_column(String(20), nullable=False)
    reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    actor: Mapped[str] = mapped_column(String(64), nullable=False) # e.g. 'system:e2', 'system:e3', 'user:01FE...'
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )

    __table_args__ = (
        Index("idx_job_state_history_job", "job_id", "at"),
    )


class WorkerLiveness(Base):
    """
    Heartbeat monitoring table tracking execution worker liveness.
    """
    __tablename__ = "worker_liveness"

    attempt_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("attempts.attempt_id", ondelete="RESTRICT"), 
        primary_key=True
    )
    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        nullable=False
    )
    last_beat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="alive", nullable=False) # 'alive', 'lost', 'terminated'

    __table_args__ = (
        CheckConstraint("status IN ('alive', 'lost', 'terminated')", name="chk_worker_status"),
        Index("idx_worker_liveness_status", "status", "last_beat_at"),
    )

    attempt: Mapped["Attempt"] = relationship("Attempt", back_populates="liveness")


class OtpVerification(Base):
    """
    Mobile OTP verification records for self-service student registration.
    """
    __tablename__ = "otp_verifications"

    otp_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"),
        primary_key=True,
        autoincrement=True
    )
    mobile_number: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    otp_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    purpose: Mapped[str] = mapped_column(String(24), default="signup", nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (
        Index("idx_otp_mobile_created", "mobile_number", "created_at"),
    )


class FacultyStudent(Base):
    """
    Many-to-many mapping allowing multiple faculty advisors to map the same student.
    """
    __tablename__ = "faculty_students"

    faculty_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True
    )
    student_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False
    )

    __table_args__ = (
        Index("idx_faculty_students_student", "student_id"),
    )
