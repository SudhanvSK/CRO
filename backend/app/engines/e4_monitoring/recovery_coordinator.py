"""
E4 Recovery Coordinator Service
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
import logging
from typing import Optional, Callable
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.jobs import Job
from app.models.execution import Attempt
from app.engines.e4_monitoring.schemas import JobState
from app.engines.e4_monitoring.state_service import state_service

logger = logging.getLogger("cro.e4.recovery")

class RecoveryCoordinator:
    def __init__(self):
        self._stop_worker_fn: Optional[Callable[[int], bool]] = None
        self._release_resources_fn: Optional[Callable[[Session, int], any]] = None
        self._requeue_job_fn: Optional[Callable[[int], bool]] = None
        self._recovery_listeners: list = []

    def register_recovery_listener(self, callback: Callable[[dict], None]) -> None:
        self._recovery_listeners.append(callback)

    def _broadcast_recovery(self, data: dict) -> None:
        for cb in self._recovery_listeners:
            try:
                cb(data)
            except Exception as e:
                logger.error(f"Error in recovery listener: {e}", exc_info=True)

    def register_engine_callbacks(
        self,
        stop_worker_fn: Callable[[int], bool],
        release_resources_fn: Callable[[Session, int], any],
        requeue_job_fn: Callable[[int], bool]
    ) -> None:
        """Connects E1 stop, E3 release, and E2 requeue operations"""
        self._stop_worker_fn = stop_worker_fn
        self._release_resources_fn = release_resources_fn
        self._requeue_job_fn = requeue_job_fn

    def recover_failed_worker(self, session: Session, attempt_id: int, job_id: int) -> bool:
        """
        Executes the 4-step recovery workflow:
        1. Mark attempt failed: worker lost.
        2. E1 stops leftover processes and confirms termination.
        3. E3 releases allocated resources.
        4. E2 requeues job if retry_count < 2, preserving initial submitted_at.
        """
        logger.info(f"Initiating recovery for job_id={job_id}, attempt_id={attempt_id}")

        job = session.query(Job).filter(Job.job_id == job_id).first()
        if not job:
            logger.error(f"Cannot recover non-existent job {job_id}")
            return False

        # Step 1: Update attempt record
        attempt = session.query(Attempt).filter(Attempt.attempt_id == attempt_id).first()
        if attempt:
            attempt.ended_at = datetime.now(timezone.utc)
            attempt.end_reason = "worker_lost"
            attempt.verdict = "Worker Failure"
            session.commit()

        # Step 2: Stop leftover worker processes via E1
        if self._stop_worker_fn:
            logger.info(f"Calling E1 to stop and confirm termination for job {job_id}")
            self._stop_worker_fn(job_id)

        # Transition job state to 'failed'
        if job.state in (JobState.RUNNING.value, JobState.ALLOCATED.value):
            state_service.transition_job_state(
                session=session,
                job_id=job_id,
                to_state=JobState.FAILED,
                actor="system:e4",
                reason="Worker heartbeat lost after 6 seconds"
            )

        # Step 3: Release resources via E3
        if self._release_resources_fn:
            logger.info(f"Calling E3 to release resources for job {job_id}")
            self._release_resources_fn(session, job_id)

        # Transition state to 'released'
        if job.state == JobState.FAILED.value:
            state_service.transition_job_state(
                session=session,
                job_id=job_id,
                to_state=JobState.RELEASED,
                actor="system:e4",
                reason="Resources returned to pool after worker loss"
            )

        # Step 4: Requeue if retry_count < 2
        if job.retry_count < 2:
            job.retry_count += 1
            session.commit()
            logger.info(f"Requeuing job {job_id} (retry {job.retry_count}/2)")

            # Transition state from released -> queued
            state_service.transition_job_state(
                session=session,
                job_id=job_id,
                to_state=JobState.QUEUED,
                actor="system:e4",
                reason=f"Auto-recovery requeue (attempt {job.retry_count + 1})"
            )

            if self._requeue_job_fn:
                self._requeue_job_fn(job_id)

            self._broadcast_recovery({
                "job_id": job_id,
                "attempt_id": attempt_id,
                "action": "requeued",
                "retry_count": job.retry_count,
                "reason": "Worker heartbeat lost after 6.0s"
            })
            return True
        else:
            logger.warning(f"Job {job_id} reached maximum retries (2/2). Marking permanently failed.")
            self._broadcast_recovery({
                "job_id": job_id,
                "attempt_id": attempt_id,
                "action": "permanently_failed",
                "retry_count": job.retry_count,
                "reason": "Maximum recovery retries (2/2) exceeded"
            })
            return False

recovery_coordinator = RecoveryCoordinator()
