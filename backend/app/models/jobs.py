"""
E2 Workload Scheduling Models
Authoritative owner: Sudhanv Kulkarni (01FE24BCS114)
"""
from datetime import datetime, timezone
from typing import Optional, List
from sqlalchemy import (
    Integer, BigInteger, String, CheckConstraint, 
    ForeignKey, DateTime, Index
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base

class WorkloadType(Base):
    """
    Constraints and metadata for supported workload categories:
    'code_eval', 'cpu_intensive', 'memory_intensive', 'gpu_intensive', 'mixed'
    """
    __tablename__ = "workload_types"

    type_code: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(64), nullable=False)
    default_need_class: Mapped[int] = mapped_column(Integer, nullable=False)
    max_time_limit_s: Mapped[int] = mapped_column(Integer, nullable=False)
    max_cpu_milli: Mapped[int] = mapped_column(Integer, nullable=False)
    max_ram_mib: Mapped[int] = mapped_column(Integer, nullable=False)
    max_vram_mib: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    __table_args__ = (
        CheckConstraint("default_need_class BETWEEN 1 AND 5", name="chk_default_need_class"),
        CheckConstraint("max_time_limit_s > 0", name="chk_max_time_limit"),
        CheckConstraint("max_cpu_milli > 0", name="chk_max_cpu"),
        CheckConstraint("max_ram_mib > 0", name="chk_max_ram"),
        CheckConstraint("max_vram_mib >= 0", name="chk_max_vram"),
    )

    jobs: Mapped[List["Job"]] = relationship("Job", back_populates="workload_type")


class LabSession(Base):
    """
    Faculty-conducted lab slots and practical exams that derive priority.
    """
    __tablename__ = "lab_sessions"

    lab_session_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    faculty_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.user_id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False) # 'exam', 'lab'
    opens_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    cpu_milli: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    ram_mib: Mapped[int] = mapped_column(Integer, default=2048, nullable=False)

    __table_args__ = (
        CheckConstraint("kind IN ('exam', 'lab')", name="chk_lab_session_kind"),
        CheckConstraint("closes_at > opens_at", name="chk_lab_session_window"),
        Index("idx_lab_sessions_window", "opens_at", "closes_at"),
    )

    jobs: Mapped[List["Job"]] = relationship("Job", back_populates="lab_session")


class Job(Base):
    """
    Core workload job record.
    """
    __tablename__ = "jobs"

    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.user_id", ondelete="RESTRICT"), nullable=False)
    type_code: Mapped[str] = mapped_column(String(32), ForeignKey("workload_types.type_code", ondelete="RESTRICT"), nullable=False)
    lab_session_id: Mapped[Optional[int]] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("lab_sessions.lab_session_id", ondelete="RESTRICT"), 
        nullable=True
    )
    problem_id: Mapped[Optional[int]] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("problems.problem_id", ondelete="RESTRICT"), 
        nullable=True
    )
    cpu_milli: Mapped[int] = mapped_column(Integer, nullable=False)
    ram_mib: Mapped[int] = mapped_column(Integer, nullable=False)
    vram_mib: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    time_limit_s: Mapped[int] = mapped_column(Integer, nullable=False)
    payload_path: Mapped[str] = mapped_column(String(255), nullable=False)
    need_class: Mapped[int] = mapped_column(Integer, nullable=False) # 1 (Highest) to 5
    state: Mapped[str] = mapped_column(String(20), default="queued", nullable=False)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    client_ip: Mapped[Optional[str]] = mapped_column(String(45), nullable=True) # Client device LAN IP
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        onupdate=lambda: datetime.now(timezone.utc), 
        nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "state IN ('queued', 'admitted', 'allocated', 'running', 'completed', 'failed', 'cancelled', 'released')",
            name="chk_job_state"
        ),
        CheckConstraint("need_class BETWEEN 1 AND 5", name="chk_job_need_class"),
        CheckConstraint("retry_count BETWEEN 0 AND 2", name="chk_job_retry_limit"),
        CheckConstraint("cpu_milli > 0", name="chk_job_cpu_positive"),
        CheckConstraint("ram_mib > 0", name="chk_job_ram_positive"),
        CheckConstraint("vram_mib >= 0", name="chk_job_vram_non_negative"),
        CheckConstraint("time_limit_s > 0", name="chk_job_time_limit_positive"),
        Index("idx_jobs_queue_order", "need_class", "submitted_at", "job_id"),
        Index("idx_jobs_user_submitted", "user_id", "submitted_at"),
    )

    user: Mapped["User"] = relationship("User", back_populates="jobs")
    workload_type: Mapped["WorkloadType"] = relationship("WorkloadType", back_populates="jobs")
    lab_session: Mapped[Optional["LabSession"]] = relationship("LabSession", back_populates="jobs")
    problem: Mapped[Optional["Problem"]] = relationship("Problem", back_populates="jobs")
    attempts: Mapped[List["Attempt"]] = relationship("Attempt", back_populates="job", cascade="all, delete-orphan")
