"""
E3 Resource Allocation Models
Authoritative owner: Sagar Narasannavar (01FE24BCS005)
"""
from datetime import datetime, timezone
from typing import Optional, List
from sqlalchemy import (
    Integer, BigInteger, String, CheckConstraint, 
    ForeignKey, DateTime, Index
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base

class Resource(Base):
    """
    Authoritative resource capacity records.
    resource_id=1 (CPU), resource_id=2 (RAM), resource_id=3.. (GPUs)
    """
    __tablename__ = "resources"

    resource_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False) # 'cpu', 'ram', 'vram'
    gpu_index: Mapped[Optional[int]] = mapped_column(Integer, nullable=True) # 0, 1, ...
    total: Mapped[int] = mapped_column(Integer, nullable=False)
    reserved: Mapped[int] = mapped_column(Integer, nullable=False)
    allocated: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    __table_args__ = (
        CheckConstraint(
            "kind IN ('cpu', 'ram', 'vram')", 
            name="chk_resource_kind"
        ),
        CheckConstraint(
            "(kind = 'vram' AND gpu_index IS NOT NULL) OR (kind IN ('cpu', 'ram') AND gpu_index IS NULL)",
            name="chk_resource_gpu_index"
        ),
        CheckConstraint(
            "allocated >= 0 AND allocated <= (total - reserved)",
            name="chk_resource_alloc_bounds"
        ),
        CheckConstraint(
            "reserved >= 0",
            name="chk_resource_reserved_positive"
        ),
    )

    items: Mapped[List["AllocationItem"]] = relationship("AllocationItem", back_populates="resource")


class Allocation(Base):
    """
    Allocation record tracking resource commitments for jobs.
    At most one open allocation per job.
    """
    __tablename__ = "allocations"

    allocation_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("jobs.job_id", ondelete="RESTRICT"), 
        nullable=False
    )
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False) # 'open', 'released'
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )
    released_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        CheckConstraint("status IN ('open', 'released')", name="chk_allocation_status"),
        Index("idx_allocations_open_job", "job_id", unique=True, postgresql_where=(status == "open"), sqlite_where=(status == "open")),
    )

    items: Mapped[List["AllocationItem"]] = relationship("AllocationItem", back_populates="allocation", cascade="all, delete-orphan")
    audits: Mapped[List["AllocationAudit"]] = relationship("AllocationAudit", back_populates="allocation")


class AllocationItem(Base):
    """
    Detailed line-items mapping an allocation to specific resource pools.
    """
    __tablename__ = "allocation_items"

    allocation_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("allocations.allocation_id", ondelete="RESTRICT"), 
        primary_key=True
    )
    resource_id: Mapped[int] = mapped_column(
        Integer, 
        ForeignKey("resources.resource_id", ondelete="RESTRICT"), 
        primary_key=True
    )
    amount: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint("amount > 0", name="chk_item_amount_positive"),
    )

    allocation: Mapped["Allocation"] = relationship("Allocation", back_populates="items")
    resource: Mapped["Resource"] = relationship("Resource", back_populates="items")


class AllocationAudit(Base):
    """
    Append-only immutable audit trail for every allocation and release event.
    """
    __tablename__ = "allocation_audit"

    audit_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        primary_key=True, 
        autoincrement=True
    )
    job_id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("jobs.job_id", ondelete="RESTRICT"), 
        nullable=False
    )
    allocation_id: Mapped[Optional[int]] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), 
        ForeignKey("allocations.allocation_id", ondelete="RESTRICT"), 
        nullable=True
    )
    action: Mapped[str] = mapped_column(String(16), nullable=False) # 'allocate', 'refuse', 'release'
    outcome: Mapped[str] = mapped_column(String(64), nullable=False) # 'COMMITTED', 'REFUSED', 'ALREADY_RELEASED'
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), 
        default=lambda: datetime.now(timezone.utc), 
        nullable=False
    )

    __table_args__ = (
        CheckConstraint("action IN ('allocate', 'refuse', 'release')", name="chk_audit_action"),
        Index("idx_allocation_audit_job", "job_id", "at"),
    )

    allocation: Mapped[Optional["Allocation"]] = relationship("Allocation", back_populates="audits")
