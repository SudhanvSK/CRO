"""
E1 Process Execution & Code Evaluation Models
Authoritative owner: Abhishek Kuri (01FE24BCS120)
"""
from datetime import datetime, timezone
from typing import Optional, List
from sqlalchemy import (
    Integer, BigInteger, String, Text, Boolean, 
    CheckConstraint, ForeignKey, DateTime, Index, UniqueConstraint
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base

class Problem(Base):
    """
    Code-evaluation problems set by faculty.
    """
    __tablename__ = "problems"

    problem_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    created_by: Mapped[str] = mapped_column(String(64), ForeignKey("users.user_id", ondelete="RESTRICT"), nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    time_limit_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    memory_limit_mib: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )

    __table_args__ = (
        CheckConstraint("time_limit_ms > 0", name="chk_problem_time_limit"),
        CheckConstraint("memory_limit_mib > 0", name="chk_problem_memory_limit"),
    )

    test_cases: Mapped[List["TestCase"]] = relationship("TestCase", back_populates="problem", cascade="all, delete-orphan")
    jobs: Mapped[List["Job"]] = relationship("Job", back_populates="problem")


class TestCase(Base):
    """
    Hidden reference test cases for code evaluation.
    """
    __test__ = False
    __tablename__ = "test_cases"

    problem_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("problems.problem_id", ondelete="RESTRICT"), 
        primary_key=True
    )
    case_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    input_path: Mapped[str] = mapped_column(String(255), nullable=False)
    expected_path: Mapped[str] = mapped_column(String(255), nullable=False)
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    __table_args__ = (
        CheckConstraint("case_no > 0", name="chk_test_case_no"),
    )

    problem: Mapped["Problem"] = relationship("Problem", back_populates="test_cases")


class Attempt(Base):
    """
    One execution attempt of a job (attempt 1, retry 1, retry 2).
    """
    __tablename__ = "attempts"

    attempt_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("jobs.job_id", ondelete="RESTRICT"), 
        nullable=False
    )
    attempt_no: Mapped[int] = mapped_column(Integer, nullable=False) # 1, 2, or 3
    sandbox_name: Mapped[str] = mapped_column(String(64), nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    end_reason: Mapped[Optional[str]] = mapped_column(String(32), nullable=True) # 'completed', 'timeout', 'memory_limit', 'worker_lost', 'cancelled', 'error'
    verdict: Mapped[Optional[str]] = mapped_column(String(64), nullable=True) # 'Accepted', 'Wrong Answer', 'Compilation Error', etc.
    stdout_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    stderr_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    __table_args__ = (
        CheckConstraint("attempt_no BETWEEN 1 AND 3", name="chk_attempt_no_range"),
        UniqueConstraint("job_id", "attempt_no", name="uq_job_attempt_no"),
        Index("idx_attempts_open_job", "job_id", unique=True, postgresql_where=(ended_at.is_(None)), sqlite_where=(ended_at.is_(None))),
    )

    job: Mapped["Job"] = relationship("Job", back_populates="attempts")
    results: Mapped[List["TestResult"]] = relationship("TestResult", back_populates="attempt", cascade="all, delete-orphan")
    liveness: Mapped[Optional["WorkerLiveness"]] = relationship("WorkerLiveness", back_populates="attempt", uselist=False)


class TestResult(Base):
    """
    Individual test-case result for an evaluation attempt.
    """
    __test__ = False
    __tablename__ = "test_results"

    attempt_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("attempts.attempt_id", ondelete="RESTRICT"), 
        primary_key=True
    )
    case_no: Mapped[int] = mapped_column(Integer, primary_key=True)
    verdict: Mapped[str] = mapped_column(String(32), nullable=False)
    time_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    memory_kib: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint(
            "verdict IN ('Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Memory Limit Exceeded', 'Runtime Error', 'Compilation Error')",
            name="chk_result_verdict"
        ),
        CheckConstraint("time_ms >= 0", name="chk_result_time_non_negative"),
        CheckConstraint("memory_kib >= 0", name="chk_result_memory_non_negative"),
    )

    attempt: Mapped["Attempt"] = relationship("Attempt", back_populates="results")
