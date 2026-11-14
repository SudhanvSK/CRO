"""
SQLAlchemy ORM Models Index
Exposes all 15 BCNF tables across the 4 engines
"""
from app.models.base import Base
from app.models.resources import Resource, Allocation, AllocationItem, AllocationAudit
from app.models.users import User, LoginSession, JobStateHistory, WorkerLiveness
from app.models.jobs import WorkloadType, LabSession, Job
from app.models.execution import Problem, TestCase, Attempt, TestResult

__all__ = [
    "Base",
    # E3 Resource Allocation
    "Resource",
    "Allocation",
    "AllocationItem",
    "AllocationAudit",
    # E4 Monitoring & Identity
    "User",
    "LoginSession",
    "JobStateHistory",
    "WorkerLiveness",
    # E2 Scheduling & Workloads
    "WorkloadType",
    "LabSession",
    "Job",
    # E1 Execution & Evaluation
    "Problem",
    "TestCase",
    "Attempt",
    "TestResult",
]
