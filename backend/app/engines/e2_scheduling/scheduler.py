"""
E2 Workload Scheduling Engine Service
Authoritative owner: Sudhanv Kulkarni (01FE24BCS114)
"""
import logging
from typing import Optional, List, Callable, Dict
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.jobs import Job
from app.models.users import JobStateHistory
from app.engines.e2_scheduling.schemas import (
    SchedulingPolicy,
    WorkloadSubmission,
    QueueEntry,
)
from app.engines.e2_scheduling.queue_manager import QueueManager
from app.engines.e2_scheduling.validator import validator, ValidationError
from app.engines.e3_allocation.service import e3_service
from app.engines.e3_allocation.schemas import ResourceVector, AllocationOutcome, CapacitySnapshot
from app.engines.e4_monitoring.schemas import JobState
from app.engines.e4_monitoring.state_service import state_service
from app.engines.e4_monitoring.host_health import host_health_guard

logger = logging.getLogger("cro.e2")

class WorkloadSchedulingService:
    def __init__(self):
        self.queue: QueueManager = QueueManager()
        self.policy: SchedulingPolicy = SchedulingPolicy(settings.DEFAULT_SCHEDULING_POLICY)
        self._dispatch_handlers: List[Callable[[int, int, dict], None]] = []

        # Subscribe to E3 capacity changed notice to trigger an admission cycle
        e3_service.subscribe_capacity_changed(self.on_capacity_changed)

    def set_policy(self, policy: SchedulingPolicy) -> None:
        self.policy = policy
        logger.info(f"Active scheduling policy switched to: {policy.value}")

    def subscribe_dispatch(self, handler: Callable[[int, int, dict], None]) -> None:
        """Register handler to be called when a job is allocated and ready for E1 dispatch"""
        self._dispatch_handlers.append(handler)

    register_dispatch_handler = subscribe_dispatch

    def on_capacity_changed(self) -> None:
        """Event handler called by E3 when resources are freed"""
        logger.debug("Received capacity_changed event from E3.")

    def submit_workload(
        self, session: Session, user_id: str, submission: WorkloadSubmission
    ) -> Job:
        """
        Validates workload submission, creates job row with unique sequential ID,
        records initial state 'queued', and adds to queue structures.
        """
        # Step 1: Validate and derive need_class
        wt, need_class = validator.validate_and_derive_need_class(session, submission)

        now = datetime.now(timezone.utc)

        # Step 2: Create Job in database
        job = Job(
            user_id=user_id,
            type_code=wt.type_code,
            lab_session_id=submission.lab_session_id,
            problem_id=submission.problem_id,
            cpu_milli=submission.cpu_milli,
            ram_mib=submission.ram_mib,
            vram_mib=submission.vram_mib,
            time_limit_s=submission.time_limit_s,
            payload_path=submission.payload_path,
            need_class=need_class,
            state=JobState.QUEUED.value,
            retry_count=0,
            submitted_at=now,
            updated_at=now
        )
        session.add(job)
        session.commit()

        # Step 3: Record initial state transition START -> queued
        history = JobStateHistory(
            job_id=job.job_id,
            from_state="START",
            to_state=JobState.QUEUED.value,
            reason="Workload submitted and validated",
            actor="system:e2",
            at=now
        )
        session.add(history)
        session.commit()

        # Step 4: Add to queue manager
        entry = QueueEntry(
            job_id=job.job_id,
            user_id=user_id,
            need_class=need_class,
            submitted_at=now,
            cpu_milli=submission.cpu_milli,
            ram_mib=submission.ram_mib,
            vram_mib=submission.vram_mib,
            time_limit_s=submission.time_limit_s,
            lab_session_id=submission.lab_session_id,
        )
        self.queue.insert(entry)

        logger.info(f"Job {job.job_id} queued (need_class={need_class}, policy={self.policy.value})")
        return job

    def cancel_queued_job(self, session: Session, job_id: int, actor: str) -> bool:
        """Removes a waiting job from queue and transitions state to cancelled"""
        entry = self.queue.remove(job_id)
        if entry:
            state_service.transition_job_state(
                session=session,
                job_id=job_id,
                to_state=JobState.CANCELLED,
                actor=actor,
                reason="Cancelled while queued"
            )
            return True
        return False

    def requeue_job(self, session: Session, job_id: int) -> bool:
        """Re-inserts a recovered job into queue with original submitted_at and updated retry count"""
        job = session.query(Job).filter(Job.job_id == job_id).first()
        if not job:
            return False

        sub_at = job.submitted_at
        if sub_at.tzinfo is None:
            sub_at = sub_at.replace(tzinfo=timezone.utc)

        entry = QueueEntry(
            job_id=job.job_id,
            user_id=job.user_id,
            need_class=job.need_class,
            submitted_at=sub_at, # Strictly preserve original arrival time
            cpu_milli=job.cpu_milli,
            ram_mib=job.ram_mib,
            vram_mib=job.vram_mib,
            time_limit_s=job.time_limit_s,
            lab_session_id=job.lab_session_id,
        )
        self.queue.insert(entry)
        logger.info(f"Job {job.job_id} requeued into queue manager (retry {job.retry_count}/2)")
        return True

    def sync_queued_jobs_from_db(self, session: Session) -> int:
        """
        Ensures any Job rows with state='queued' in DB are present in memory QueueManager,
        and prunes any in-memory queue entries whose DB job is no longer 'queued'.
        Fixes queue desync on server reload or DB contention.
        """
        db_queued = session.query(Job).filter(Job.state == JobState.QUEUED.value).order_by(Job.submitted_at.asc(), Job.job_id.asc()).all()
        db_ids = {j.job_id for j in db_queued}
        added = 0

        for entry in self.queue.get_heap_candidates():
            if entry.job_id not in db_ids:
                self.queue.remove(entry.job_id)

        for j in db_queued:
            if not self.queue.get(j.job_id):
                sub_at = j.submitted_at.replace(tzinfo=timezone.utc) if j.submitted_at.tzinfo is None else j.submitted_at
                self.queue.insert(
                    QueueEntry(
                        job_id=j.job_id,
                        user_id=j.user_id,
                        need_class=j.need_class,
                        submitted_at=sub_at,
                        cpu_milli=j.cpu_milli,
                        ram_mib=j.ram_mib,
                        vram_mib=j.vram_mib,
                        time_limit_s=j.time_limit_s,
                        lab_session_id=j.lab_session_id,
                    )
                )
                added += 1
        return added

    def check_candidate_fits(
        self,
        candidate: QueueEntry,
        snapshot: CapacitySnapshot,
        session: Optional[Session] = None,
        active_reserves: Optional[Dict[int, Dict[str, int]]] = None,
        session_models_cache: Optional[Dict[int, object]] = None,
    ) -> bool:
        """Checks if candidate fits available snapshot capacity AND strict lab session pool if assigned."""
        if candidate.vram_mib > 0:
            fits_gpu = any(gpu.free_mib >= candidate.vram_mib for gpu in snapshot.gpus)
            if not fits_gpu:
                return False

        if candidate.lab_session_id is not None and session is not None:
            from app.models.jobs import LabSession
            sess_cache = session_models_cache if session_models_cache is not None else {}
            lab_sess = sess_cache.get(candidate.lab_session_id)
            if lab_sess is None and candidate.lab_session_id not in sess_cache:
                lab_sess = session.query(LabSession).filter(
                    LabSession.lab_session_id == candidate.lab_session_id
                ).first()
                sess_cache[candidate.lab_session_id] = lab_sess

            if lab_sess:
                used_cpu, used_ram = e3_service.get_session_usage(session, lab_sess.lab_session_id)
                sess_free_cpu = max(0, int(lab_sess.cpu_milli or 0) - used_cpu)
                sess_free_ram = max(0, int(lab_sess.ram_mib or 0) - used_ram)
                if candidate.cpu_milli > sess_free_cpu or candidate.ram_mib > sess_free_ram:
                    return False
                sess_vram_limit = int(getattr(lab_sess, "vram_mib", 0) or 0)
                if candidate.vram_mib > 0 and sess_vram_limit > 0:
                    used_vram = e3_service.get_session_vram_usage(session, lab_sess.lab_session_id)
                    sess_free_vram = max(0, sess_vram_limit - used_vram)
                    if candidate.vram_mib > sess_free_vram:
                        return False
                # Physical host ceiling check
                return (
                    candidate.cpu_milli <= snapshot.free_cpu_milli
                    and candidate.ram_mib <= snapshot.free_ram_mib
                )

        # Non-session job: protect unconsumed active session slices
        eff_free_cpu = snapshot.free_cpu_milli
        eff_free_ram = snapshot.free_ram_mib
        if active_reserves:
            unconsumed_cpu = sum(v["unconsumed_cpu"] for v in active_reserves.values())
            unconsumed_ram = sum(v["unconsumed_ram"] for v in active_reserves.values())
            eff_free_cpu = max(0, eff_free_cpu - unconsumed_cpu)
            eff_free_ram = max(0, eff_free_ram - unconsumed_ram)
            if candidate.vram_mib > 0:
                unconsumed_vram = sum(v.get("unconsumed_vram", 0) for v in active_reserves.values())
                total_gpu_free = sum(gpu.free_mib for gpu in snapshot.gpus)
                if max(0, total_gpu_free - unconsumed_vram) < candidate.vram_mib:
                    return False

        if candidate.cpu_milli > eff_free_cpu:
            return False
        if candidate.ram_mib > eff_free_ram:
            return False
        return True

    def _can_ever_fit(
        self,
        candidate: QueueEntry,
        snapshot: CapacitySnapshot,
        session: Session,
    ) -> bool:
        """Returns True if candidate is within total allocatable host & session capacity."""
        max_host_cpu = max(0, snapshot.total_cpu_milli - snapshot.reserved_cpu_milli)
        max_host_ram = max(0, snapshot.total_ram_mib - snapshot.reserved_ram_mib)
        if candidate.cpu_milli > max_host_cpu or candidate.ram_mib > max_host_ram:
            return False
        if candidate.lab_session_id is not None:
            from app.models.jobs import LabSession
            lab_sess = session.query(LabSession).filter(
                LabSession.lab_session_id == candidate.lab_session_id
            ).first()
            if lab_sess:
                if candidate.cpu_milli > (lab_sess.cpu_milli or 0) or candidate.ram_mib > (lab_sess.ram_mib or 0):
                    return False
                sess_vram_limit = int(getattr(lab_sess, "vram_mib", 0) or 0)
                if candidate.vram_mib > 0 and sess_vram_limit > 0 and candidate.vram_mib > sess_vram_limit:
                    return False
        return True

    def run_admission_cycle(self, session: Session) -> Optional[int]:
        """
        Executes one admission cycle (ticks every 0.5s or on capacity changed):
        1. Checks host health; aborts if paused.
        2. Queries E3 for non-locking capacity snapshot & active session budgets.
        3. Selects candidate by active policy (FCFS or Priority by Need with 60s starvation guard).
        4. Submits candidate to E3 allocation transaction.
        5. If COMMITTED: removes from queue and dispatches.
        6. If REFUSED: keeps in queue preserving arrival order.
        """
        # Step 1: Check admission pause guard
        if host_health_guard.is_admission_paused():
            logger.debug("Admission cycle skipped: admissions currently paused by E4.")
            return None

        if self.queue.is_empty():
            return None

        # Step 2: Read advisory capacity snapshot & active session budgets from E3
        snapshot = e3_service.get_capacity_snapshot(session)
        active_reserves = e3_service.get_active_session_reserves(session)
        session_models_cache: Dict[int, object] = {}

        # Step 3: Select Candidate based on Policy
        candidate: Optional[QueueEntry] = None
        now = datetime.now(timezone.utc)

        if self.policy == SchedulingPolicy.FCFS:
            # FCFS: Check the head of the FIFO list
            head = self.queue.head_fifo()
            if head and self.check_candidate_fits(head, snapshot, session, active_reserves, session_models_cache):
                candidate = head
            else:
                return None

        elif self.policy == SchedulingPolicy.PRIORITY_BY_NEED:
            # Check 60-Second Anti-Starvation Guard (BR-10)
            oldest = self.queue.head_fifo()
            starving_same_domain = False
            oldest_domain = oldest.lab_session_id if oldest else None
            if oldest:
                oldest_sub = (
                    oldest.submitted_at.replace(tzinfo=timezone.utc)
                    if oldest.submitted_at.tzinfo is None
                    else oldest.submitted_at
                )
                wait_duration = (now - oldest_sub).total_seconds()
                if wait_duration >= settings.STARVATION_THRESHOLD_SECONDS:
                    logger.warning(
                        f"Starvation guard triggered! Oldest job {oldest.job_id} has waited {wait_duration:.1f}s. "
                        f"Prioritizing within domain={oldest_domain}."
                    )
                    if self.check_candidate_fits(oldest, snapshot, session, active_reserves, session_models_cache):
                        candidate = oldest
                    elif self._can_ever_fit(oldest, snapshot, session):
                        # Only hold jobs in the SAME pool domain; never starve an independent LabSession pool
                        starving_same_domain = True

            if not candidate:
                candidates = self.queue.get_heap_candidates()
                for c in candidates:
                    if starving_same_domain and c.lab_session_id == oldest_domain:
                        continue
                    if self.check_candidate_fits(c, snapshot, session, active_reserves, session_models_cache):
                        candidate = c
                        break

        if not candidate:
            return None

        # Verify job in DB is still queued before transitioning (avoids duplicate dispatch race)
        db_job = session.query(Job).filter(Job.job_id == candidate.job_id).first()
        if not db_job or db_job.state != JobState.QUEUED.value:
            self.queue.remove(candidate.job_id)
            return None

        # Step 4: Submit candidate to E3 for atomic allocation
        logger.info(f"Submitting job {candidate.job_id} to E3 for resource allocation")

        state_service.transition_job_state(
            session=session,
            job_id=candidate.job_id,
            to_state=JobState.ADMITTED,
            actor="system:e2",
            reason=f"Admitted via {self.policy.value} policy"
        )

        vector = ResourceVector(
            cpu_milli=candidate.cpu_milli,
            ram_mib=candidate.ram_mib,
            vram_mib=candidate.vram_mib
        )
        alloc_result = e3_service.allocate(session, candidate.job_id, vector)

        if alloc_result.outcome == AllocationOutcome.COMMITTED:
            self.queue.remove(candidate.job_id)
            logger.info(
                f"Job {candidate.job_id} allocated successfully (allocation_id={alloc_result.allocation_id}, "
                f"gpu={alloc_result.gpu_index})"
            )

            dispatch_info = {
                "allocation_id": alloc_result.allocation_id,
                "gpu_index": alloc_result.gpu_index,
                "cpu_milli": candidate.cpu_milli,
                "ram_mib": candidate.ram_mib,
                "time_limit_s": candidate.time_limit_s
            }
            for handler in self._dispatch_handlers:
                try:
                    handler(candidate.job_id, alloc_result.allocation_id, dispatch_info)
                except Exception as e:
                    logger.error(f"Error in dispatch handler: {e}", exc_info=True)

            return candidate.job_id

        else:
            logger.warning(
                f"Allocation refused for job {candidate.job_id}: {alloc_result.reason}. "
                f"Returning job to queued state in same position."
            )
            state_service.transition_job_state(
                session=session,
                job_id=candidate.job_id,
                to_state=JobState.QUEUED,
                actor="system:e2",
                reason="Restored to queue after allocation refusal"
            )
            return None

e2_scheduler = WorkloadSchedulingService()
