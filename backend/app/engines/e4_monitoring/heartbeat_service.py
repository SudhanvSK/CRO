"""
E4 Worker Heartbeat and Failure Detection Service
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
import logging
from typing import Optional, List, Callable
from datetime import datetime, timezone, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import and_

from app.core.config import settings
from app.models.users import WorkerLiveness
from app.models.execution import Attempt
from app.engines.e4_monitoring.schemas import WorkerStatus

logger = logging.getLogger("cro.e4.heartbeat")

class HeartbeatMonitorService:
    def __init__(self):
        self._recovery_handlers: List[Callable[[int, int], None]] = []

    def subscribe_worker_lost(self, handler: Callable[[int, int], None]) -> None:
        """Register handler to be called when a worker is lost: handler(attempt_id, job_id)"""
        self._recovery_handlers.append(handler)

    def register_worker(self, session: Session, attempt_id: int, job_id: int) -> WorkerLiveness:
        """Initializes heartbeat tracking for a new worker execution attempt"""
        now = datetime.now(timezone.utc)
        existing = session.query(WorkerLiveness).filter(WorkerLiveness.attempt_id == attempt_id).first()
        if existing:
            existing.job_id = job_id
            existing.last_beat_at = now
            existing.status = WorkerStatus.ALIVE.value
            session.commit()
            return existing

        liveness = WorkerLiveness(
            attempt_id=attempt_id,
            job_id=job_id,
            last_beat_at=now,
            status=WorkerStatus.ALIVE.value
        )
        session.add(liveness)
        session.commit()
        return liveness

    def record_heartbeat(self, session: Session, attempt_id: int, timestamp: Optional[datetime] = None) -> bool:
        """
        Records a worker heartbeat.
        If the worker was already marked lost or terminated, the heartbeat is ignored.
        """
        liveness = session.query(WorkerLiveness).filter(
            WorkerLiveness.attempt_id == attempt_id
        ).first()

        if not liveness:
            logger.warning(f"Heartbeat received for unregistered attempt_id={attempt_id}")
            return False

        # Reject late heartbeats if worker was already marked lost or terminated
        if liveness.status != WorkerStatus.ALIVE.value:
            logger.info(f"Ignoring late heartbeat for attempt_id={attempt_id} (status: {liveness.status})")
            return False

        liveness.last_beat_at = timestamp or datetime.now(timezone.utc)
        session.commit()
        return True

    def sweep_lost_workers(self, session: Session) -> List[WorkerLiveness]:
        """
        Sweeps the liveness table for active workers with no heartbeat for > 6 seconds.
        Marks worker lost (exactly once) and triggers recovery handlers.
        Returns list of newly lost WorkerLiveness records.
        """
        now = datetime.now(timezone.utc)
        threshold = now - timedelta(seconds=settings.WORKER_LOST_TIMEOUT_SECONDS)

        # Find alive workers that missed heartbeats
        lost_workers = session.query(WorkerLiveness).filter(
            and_(
                WorkerLiveness.status == WorkerStatus.ALIVE.value,
                WorkerLiveness.last_beat_at < threshold
            )
        ).all()

        lost_records = []
        for w in lost_workers:
            # Mark lost once
            w.status = WorkerStatus.LOST.value
            lost_records.append(w)
            session.commit()

            logger.warning(
                f"Worker loss detected for attempt_id={w.attempt_id}, job_id={w.job_id}. "
                f"Last heartbeat was at {w.last_beat_at} (> {settings.WORKER_LOST_TIMEOUT_SECONDS}s ago)."
            )

            # Trigger recovery handlers
            for handler in self._recovery_handlers:
                try:
                    handler(w.attempt_id, w.job_id)
                except Exception as e:
                    logger.error(f"Error in recovery handler for attempt_id={w.attempt_id}: {e}", exc_info=True)

        return lost_records

    def terminate_worker(self, session: Session, attempt_id: int) -> None:
        """Marks a worker cleanly terminated upon normal completion or shutdown"""
        liveness = session.query(WorkerLiveness).filter(
            WorkerLiveness.attempt_id == attempt_id
        ).first()
        if liveness:
            liveness.status = WorkerStatus.TERMINATED.value
            session.commit()

heartbeat_service = HeartbeatMonitorService()
