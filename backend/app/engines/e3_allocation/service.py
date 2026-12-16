"""
E3 Transaction-Safe Resource Allocation Engine Service
Authoritative owner: Sagar Narasannavar (01FE24BCS005)
"""
import logging
import threading
from typing import Optional, List, Dict, Callable
from datetime import datetime, timezone
from sqlalchemy import select, func, and_
from sqlalchemy.orm import Session

from app.models.resources import Resource, Allocation, AllocationItem, AllocationAudit
from app.models.jobs import Job, LabSession
from app.models.users import JobStateHistory
from app.engines.e3_allocation.schemas import (
    ResourceVector,
    CapacitySnapshot,
    GPUCapacity,
    AllocationResult,
    AllocationOutcome,
    ReleaseResult,
    ReleaseOutcome,
)

logger = logging.getLogger("cro.e3")

class ResourceAllocationService:
    def __init__(self):
        self._capacity_listeners: List[Callable[[], None]] = []
        # SQLite dialect fallback lock for concurrent threads
        self._sqlite_mutex = threading.RLock()

    def subscribe_capacity_changed(self, callback: Callable[[], None]) -> None:
        """Register a callback (e.g. from E2) to wake admission when capacity changes"""
        self._capacity_listeners.append(callback)

    register_capacity_listener = subscribe_capacity_changed

    def _notify_capacity_changed(self) -> None:
        for cb in self._capacity_listeners:
            try:
                cb()
            except Exception as e:
                logger.error(f"Error in capacity changed listener: {e}", exc_info=True)

    def get_session_usage(self, session: Session, lab_session_id: int) -> tuple[int, int]:
        """Returns currently open (cpu_milli, ram_mib) allocated to running/allocated jobs in this lab session."""
        row = session.query(
            func.coalesce(func.sum(Job.cpu_milli), 0),
            func.coalesce(func.sum(Job.ram_mib), 0),
        ).join(
            Allocation, Allocation.job_id == Job.job_id
        ).filter(
            and_(
                Job.lab_session_id == lab_session_id,
                Allocation.status == "open",
            )
        ).first()
        return (int(row[0] or 0), int(row[1] or 0)) if row else (0, 0)

    def get_session_vram_usage(self, session: Session, lab_session_id: int) -> int:
        """Returns currently open VRAM (MiB) allocated to running/allocated jobs in this lab session."""
        val = session.query(
            func.coalesce(func.sum(Job.vram_mib), 0)
        ).join(
            Allocation, Allocation.job_id == Job.job_id
        ).filter(
            and_(
                Job.lab_session_id == lab_session_id,
                Allocation.status == "open",
            )
        ).scalar()
        return int(val or 0)

    def get_active_session_reserves(self, session: Session) -> Dict[int, Dict[str, int]]:
        """
        Returns a mapping of active lab_session_id -> budget/usage/remaining for sessions open right now.
        """
        now = datetime.now(timezone.utc)
        sessions = session.query(LabSession).all()
        active_map: Dict[int, Dict[str, int]] = {}
        for s in sessions:
            s_open = s.opens_at.replace(tzinfo=timezone.utc) if s.opens_at.tzinfo is None else s.opens_at
            s_close = s.closes_at.replace(tzinfo=timezone.utc) if s.closes_at.tzinfo is None else s.closes_at
            if s_open <= now <= s_close:
                used_cpu, used_ram = self.get_session_usage(session, s.lab_session_id)
                used_vram = self.get_session_vram_usage(session, s.lab_session_id)
                total_cpu = int(getattr(s, "cpu_milli", 2000) or 2000)
                total_ram = int(getattr(s, "ram_mib", 2048) or 2048)
                total_vram = int(getattr(s, "vram_mib", 0) or 0)
                active_map[s.lab_session_id] = {
                    "total_cpu": total_cpu,
                    "total_ram": total_ram,
                    "total_vram": total_vram,
                    "used_cpu": used_cpu,
                    "used_ram": used_ram,
                    "used_vram": used_vram,
                    "free_cpu": max(0, total_cpu - used_cpu),
                    "free_ram": max(0, total_ram - used_ram),
                    "free_vram": max(0, total_vram - used_vram),
                    "unconsumed_cpu": max(0, total_cpu - used_cpu),
                    "unconsumed_ram": max(0, total_ram - used_ram),
                    "unconsumed_vram": max(0, total_vram - used_vram),
                }
        return active_map

    def get_capacity_snapshot(self, session: Session) -> CapacitySnapshot:
        """
        Advisory non-locking snapshot of free, allocated, and reserved capacity.
        Used by E2 preliminary fit checking and dashboard monitoring.
        """
        resources = session.query(Resource).order_by(Resource.resource_id.asc()).all()

        cpu_res = next((r for r in resources if r.kind == "cpu"), None)
        ram_res = next((r for r in resources if r.kind == "ram"), None)

        if not cpu_res or not ram_res:
            raise RuntimeError("Database resources table is not properly initialized.")

        free_cpu = max(0, cpu_res.total - cpu_res.reserved - cpu_res.allocated)
        free_ram = max(0, ram_res.total - ram_res.reserved - ram_res.allocated)

        gpus_capacity = []
        for r in resources:
            if r.kind == "vram":
                free_vram = max(0, r.total - r.reserved - r.allocated)
                gpus_capacity.append(
                    GPUCapacity(
                        gpu_index=r.gpu_index if r.gpu_index is not None else 0,
                        resource_id=r.resource_id,
                        total_mib=r.total,
                        reserved_mib=r.reserved,
                        allocated_mib=r.allocated,
                        free_mib=free_vram,
                    )
                )

        return CapacitySnapshot(
            total_cpu_milli=cpu_res.total,
            free_cpu_milli=free_cpu,
            allocated_cpu_milli=cpu_res.allocated,
            reserved_cpu_milli=cpu_res.reserved,
            total_ram_mib=ram_res.total,
            free_ram_mib=free_ram,
            allocated_ram_mib=ram_res.allocated,
            reserved_ram_mib=ram_res.reserved,
            gpus=gpus_capacity,
        )

    def allocate(self, session: Session, job_id: int, vector: ResourceVector) -> AllocationResult:
        """
        Executes the 13-step ACID allocation transaction:
        1. Begin transaction.
        2. Identify required resource rows.
        3. Lock rows in strictly ascending resource_id order (SELECT FOR UPDATE).
        4. Recheck latest capacity inside locks.
        5. Verify allocated + requested <= total - reserved.
        6. Select best-fit single GPU satisfying VRAM.
        7. Update allocated counters.
        8. Insert allocation record.
        9. Insert allocation_items.
        10. Insert allocation_audit row.
        11. Update job state to 'allocated'.
        12. Commit.
        13. If insufficient: rollback, write refusal audit, return REFUSED.
        """
        is_sqlite = (session.bind and session.bind.dialect.name == "sqlite")
        
        # In SQLite, acquire mutex to emulate table-level write serialization
        if is_sqlite:
            self._sqlite_mutex.acquire()

        try:
            # Step 2 & 3: Determine resource rows to lock in strictly ascending order
            query = session.query(Resource).order_by(Resource.resource_id.asc())
            if not is_sqlite:
                query = query.with_for_update()

            locked_resources = query.all()
            res_map: Dict[int, Resource] = {r.resource_id: r for r in locked_resources}

            cpu_res = res_map.get(1)
            ram_res = res_map.get(2)

            if not cpu_res or not ram_res:
                return AllocationResult(
                    outcome=AllocationOutcome.REFUSED,
                    reason="System resource rows missing from database"
                )

            # Step 4 & 5: Verify CPU and RAM fit (enforcing strict per-session slice isolation when applicable)
            cpu_available = cpu_res.total - cpu_res.reserved - cpu_res.allocated
            ram_available = ram_res.total - ram_res.reserved - ram_res.allocated

            job_obj = session.query(Job).filter(Job.job_id == job_id).first()
            active_reserves = self.get_active_session_reserves(session)

            if job_obj and job_obj.lab_session_id is not None:
                lab_sess = session.query(LabSession).filter(
                    LabSession.lab_session_id == job_obj.lab_session_id
                ).first()
                if lab_sess:
                    used_s_cpu, used_s_ram = self.get_session_usage(session, lab_sess.lab_session_id)
                    sess_free_cpu = max(0, int(lab_sess.cpu_milli or 0) - used_s_cpu)
                    sess_free_ram = max(0, int(lab_sess.ram_mib or 0) - used_s_ram)
                    if vector.cpu_milli > sess_free_cpu or vector.ram_mib > sess_free_ram:
                        self._record_refusal(
                            session, job_id,
                            f"Insufficient session capacity for LabSession #{lab_sess.lab_session_id}: "
                            f"requested CPU={vector.cpu_milli} (session_free={sess_free_cpu}), "
                            f"RAM={vector.ram_mib} (session_free={sess_free_ram})"
                        )
                        return AllocationResult(
                            outcome=AllocationOutcome.REFUSED,
                            reason="Insufficient lab session CPU or RAM budget"
                        )
                    sess_vram_limit = int(getattr(lab_sess, "vram_mib", 0) or 0)
                    if vector.vram_mib > 0 and sess_vram_limit > 0:
                        used_s_vram = self.get_session_vram_usage(session, lab_sess.lab_session_id)
                        sess_free_vram = max(0, sess_vram_limit - used_s_vram)
                        if vector.vram_mib > sess_free_vram:
                            self._record_refusal(
                                session, job_id,
                                f"Insufficient session VRAM for LabSession #{lab_sess.lab_session_id}: "
                                f"requested VRAM={vector.vram_mib} (session_free={sess_free_vram})"
                            )
                            return AllocationResult(
                                outcome=AllocationOutcome.REFUSED,
                                reason="Insufficient lab session GPU VRAM budget"
                            )
            else:
                # Non-session jobs must respect unconsumed slices reserved for active lab sessions
                unconsumed_cpu = sum(v["unconsumed_cpu"] for v in active_reserves.values())
                unconsumed_ram = sum(v["unconsumed_ram"] for v in active_reserves.values())
                cpu_available = max(0, cpu_available - unconsumed_cpu)
                ram_available = max(0, ram_available - unconsumed_ram)

            if vector.cpu_milli > cpu_available or vector.ram_mib > ram_available:
                self._record_refusal(
                    session, job_id, 
                    f"Insufficient capacity: requested CPU={vector.cpu_milli} (free={cpu_available}), "
                    f"RAM={vector.ram_mib} (free={ram_available})"
                )
                return AllocationResult(
                    outcome=AllocationOutcome.REFUSED,
                    reason="Insufficient CPU or RAM capacity"
                )

            # Step 6: GPU Best-Fit Selection on a single GPU
            selected_gpu_res: Optional[Resource] = None
            if vector.vram_mib > 0:
                if not (job_obj and job_obj.lab_session_id is not None):
                    unconsumed_vram = sum(v.get("unconsumed_vram", 0) for v in active_reserves.values())
                    total_vram_free = sum(
                        max(0, r.total - r.reserved - r.allocated)
                        for r in locked_resources
                        if r.kind == "vram"
                    )
                    if max(0, total_vram_free - unconsumed_vram) < vector.vram_mib:
                        self._record_refusal(
                            session, job_id,
                            f"Insufficient unreserved VRAM: requested {vector.vram_mib} MiB, "
                            f"remaining outside active sessions={max(0, total_vram_free - unconsumed_vram)} MiB"
                        )
                        return AllocationResult(
                            outcome=AllocationOutcome.REFUSED,
                            reason="Insufficient GPU VRAM outside active session reserves"
                        )

                gpu_candidates = [
                    r for r in locked_resources 
                    if r.kind == "vram" and (r.total - r.reserved - r.allocated) >= vector.vram_mib
                ]

                if not gpu_candidates:
                    self._record_refusal(
                        session, job_id, 
                        f"Insufficient VRAM: requested {vector.vram_mib} MiB, no single GPU fits"
                    )
                    return AllocationResult(
                        outcome=AllocationOutcome.REFUSED,
                        reason="No single GPU satisfies requested VRAM"
                    )

                # Best-fit: choose the GPU with minimum free VRAM that satisfies the request
                selected_gpu_res = min(
                    gpu_candidates, 
                    key=lambda g: (g.total - g.reserved - g.allocated)
                )

            # Step 7: Update allocated counters
            cpu_res.allocated += vector.cpu_milli
            ram_res.allocated += vector.ram_mib
            if selected_gpu_res:
                selected_gpu_res.allocated += vector.vram_mib

            # Step 8: Insert allocation record
            allocation = Allocation(
                job_id=job_id,
                status="open",
                created_at=datetime.now(timezone.utc)
            )
            session.add(allocation)
            session.flush() # Generate allocation_id

            allocated_id = allocation.allocation_id
            gpu_idx = selected_gpu_res.gpu_index if selected_gpu_res else None

            # Step 9: Insert allocation_items
            items = [
                AllocationItem(allocation_id=allocated_id, resource_id=cpu_res.resource_id, amount=vector.cpu_milli),
                AllocationItem(allocation_id=allocated_id, resource_id=ram_res.resource_id, amount=vector.ram_mib),
            ]
            if selected_gpu_res:
                items.append(
                    AllocationItem(
                        allocation_id=allocated_id, 
                        resource_id=selected_gpu_res.resource_id, 
                        amount=vector.vram_mib
                    )
                )
            session.add_all(items)

            # Step 10: Insert audit record
            audit = AllocationAudit(
                job_id=job_id,
                allocation_id=allocated_id,
                action="allocate",
                outcome="COMMITTED",
                at=datetime.now(timezone.utc)
            )
            session.add(audit)

            # Step 11: Update job state to 'allocated'
            job = session.query(Job).filter(Job.job_id == job_id).first()
            if job:
                old_state = job.state
                job.state = "allocated"
                job.updated_at = datetime.now(timezone.utc)

                # Record state history
                history = JobStateHistory(
                    job_id=job_id,
                    from_state=old_state,
                    to_state="allocated",
                    reason="Resources committed by E3",
                    actor="system:e3",
                    at=datetime.now(timezone.utc)
                )
                session.add(history)

            # Step 12: Commit
            session.commit()

            return AllocationResult(
                outcome=AllocationOutcome.COMMITTED,
                allocation_id=allocated_id,
                gpu_index=gpu_idx
            )

        except Exception as e:
            session.rollback()
            logger.error(f"Allocation transaction failed for job_id={job_id}: {e}", exc_info=True)
            self._record_refusal(session, job_id, f"Transaction error: {str(e)}")
            return AllocationResult(
                outcome=AllocationOutcome.REFUSED,
                reason=f"Transaction failure: {str(e)}"
            )
        finally:
            if is_sqlite:
                self._sqlite_mutex.release()

    def release(self, session: Session, job_id: int) -> ReleaseResult:
        """
        Executes the 11-step idempotent release transaction:
        1. Begin transaction.
        2. Lock open allocation record for job.
        3. If already released or missing, return ALREADY_RELEASED.
        4. Lock related resource rows in ascending resource_id order.
        5. Subtract allocated amounts.
        6. Mark allocation released.
        7. Insert release audit record.
        8. Update job state to 'released'.
        9. Commit.
        10. Notify E2 capacity changed.
        """
        is_sqlite = (session.bind and session.bind.dialect.name == "sqlite")
        if is_sqlite:
            self._sqlite_mutex.acquire()

        released_result: Optional[ReleaseResult] = None
        try:
            # Step 2: Lock open allocation for job
            alloc_query = session.query(Allocation).filter(
                and_(Allocation.job_id == job_id, Allocation.status == "open")
            )
            if not is_sqlite:
                alloc_query = alloc_query.with_for_update()

            allocation = alloc_query.first()

            # Step 3: Idempotency check
            if not allocation:
                return ReleaseResult(outcome=ReleaseOutcome.ALREADY_RELEASED)

            allocated_id = allocation.allocation_id

            # Retrieve items
            items = session.query(AllocationItem).filter(
                AllocationItem.allocation_id == allocated_id
            ).all()

            if not items:
                allocation.status = "released"
                allocation.released_at = datetime.now(timezone.utc)
                session.commit()
                released_result = ReleaseResult(outcome=ReleaseOutcome.RELEASED, allocation_id=allocated_id)
                return released_result

            # Step 4: Lock affected resource rows in strictly ascending resource_id order
            item_res_ids = sorted([item.resource_id for item in items])
            res_query = session.query(Resource).filter(
                Resource.resource_id.in_(item_res_ids)
            ).order_by(Resource.resource_id.asc())

            if not is_sqlite:
                res_query = res_query.with_for_update()

            locked_resources = {r.resource_id: r for r in res_query.all()}

            # Step 5: Subtract allocated amounts
            released_cpu = 0
            released_ram = 0
            released_vram = 0
            gpu_idx = None

            for item in items:
                res = locked_resources.get(item.resource_id)
                if res:
                    res.allocated = max(0, res.allocated - item.amount)
                    if res.kind == "cpu":
                        released_cpu = item.amount
                    elif res.kind == "ram":
                        released_ram = item.amount
                    elif res.kind == "vram":
                        released_vram = item.amount
                        gpu_idx = res.gpu_index

            # Step 6: Mark allocation released
            allocation.status = "released"
            allocation.released_at = datetime.now(timezone.utc)

            # Step 7: Write release audit record
            audit = AllocationAudit(
                job_id=job_id,
                allocation_id=allocated_id,
                action="release",
                outcome="RELEASED",
                at=datetime.now(timezone.utc)
            )
            session.add(audit)

            # Step 8: Update job state to 'released'
            job = session.query(Job).filter(Job.job_id == job_id).first()
            if job and job.state != "released":
                old_state = job.state
                job.state = "released"
                job.updated_at = datetime.now(timezone.utc)
                history = JobStateHistory(
                    job_id=job_id,
                    from_state=old_state,
                    to_state="released",
                    reason="Resources released by E3",
                    actor="system:e3",
                    at=datetime.now(timezone.utc)
                )
                session.add(history)

            # Step 9: Commit
            session.commit()
            released_result = ReleaseResult(
                outcome=ReleaseOutcome.RELEASED,
                allocation_id=allocated_id,
                released_cpu_milli=released_cpu,
                released_ram_mib=released_ram,
                released_vram_mib=released_vram,
                gpu_index=gpu_idx
            )
            return released_result
        except Exception:
            session.rollback()
            raise
        finally:
            if is_sqlite:
                self._sqlite_mutex.release()
            # Step 10: Notify E2 strictly AFTER releasing SQLite mutex so awakened admission loop never contends
            if released_result is not None:
                self._notify_capacity_changed()

    def reconcile_allocations(self, session: Session) -> Dict[str, any]:
        """
        Verifies that resources.allocated matches the sum of open allocation_items.
        Returns drift details. Zero drift means 100% consistency.
        """
        resources = session.query(Resource).order_by(Resource.resource_id.asc()).all()
        results = []
        has_drift = False

        for r in resources:
            sum_open = session.query(func.coalesce(func.sum(AllocationItem.amount), 0)).join(
                Allocation, AllocationItem.allocation_id == Allocation.allocation_id
            ).filter(
                and_(
                    AllocationItem.resource_id == r.resource_id,
                    Allocation.status == "open"
                )
            ).scalar()

            drift = r.allocated - sum_open
            if drift != 0:
                has_drift = True

            results.append({
                "resource_id": r.resource_id,
                "kind": r.kind,
                "gpu_index": r.gpu_index,
                "stored_allocated": r.allocated,
                "calculated_allocated": sum_open,
                "drift": drift
            })

        return {
            "consistent": not has_drift,
            "details": results
        }

    def repair_drift(self, session: Session) -> dict:
        """
        Authoritative reconciliation repair:
        Resets stored allocated amounts to strictly match open allocation items.
        Guards against repairing blindly while active jobs are in-flight (BR-05).
        """
        active_jobs = session.query(Job).filter(Job.state.in_(["allocated", "running"])).all()
        if active_jobs:
            active_ids = [j.job_id for j in active_jobs]
            raise RuntimeError(
                f"Cannot repair resource totals while {len(active_jobs)} active jobs are in-flight "
                f"(Job IDs: {active_ids}). Wait for active jobs to complete or release before repairing drift."
            )

        is_sqlite = (session.bind and session.bind.dialect.name == "sqlite")
        query = session.query(Resource).order_by(Resource.resource_id.asc())
        if not is_sqlite:
            query = query.with_for_update()
        resources = query.all()

        repaired = []
        for r in resources:
            sum_open = session.query(
                func.coalesce(func.sum(AllocationItem.amount), 0)
            ).join(
                Allocation, Allocation.allocation_id == AllocationItem.allocation_id
            ).filter(
                and_(
                    AllocationItem.resource_id == r.resource_id,
                    Allocation.status == "open"
                )
            ).scalar()

            old_val = r.allocated
            r.allocated = sum_open
            repaired.append({"resource_id": r.resource_id, "kind": r.kind, "old": old_val, "repaired": sum_open})

        session.commit()
        return {"status": "repaired", "resources": repaired}

    def _record_refusal(self, session: Session, job_id: int, reason: str) -> None:
        """Safely records a refusal in allocation_audit without modifying capacity"""
        try:
            audit = AllocationAudit(
                job_id=job_id,
                allocation_id=None,
                action="refuse",
                outcome=f"REFUSED: {reason[:50]}",
                at=datetime.now(timezone.utc)
            )
            session.add(audit)
            session.commit()
        except Exception as e:
            session.rollback()
            logger.error(f"Failed to record refusal audit for job_id={job_id}: {e}")

# Singleton instance
e3_service = ResourceAllocationService()
