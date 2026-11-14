"""
E4 State Tracking and FSM Lifecycle Guard
Authoritative owner: Aniruddh Naik (01FE24BCS034)
"""
import logging
from typing import Optional, Dict, Set, Callable, List
from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models.jobs import Job
from app.models.users import JobStateHistory
from app.engines.e4_monitoring.schemas import JobState

logger = logging.getLogger("cro.e4.state")

class InvalidStateTransitionError(Exception):
    """Raised when an illegal state transition is attempted"""
    pass

class StateTrackingService:
    # Explicit mapping of permitted state transitions
    PERMITTED_TRANSITIONS: Dict[str, Set[str]] = {
        JobState.QUEUED: {JobState.ADMITTED, JobState.CANCELLED},
        JobState.ADMITTED: {JobState.ALLOCATED, JobState.QUEUED},
        JobState.ALLOCATED: {JobState.RUNNING, JobState.CANCELLED},
        JobState.RUNNING: {JobState.COMPLETED, JobState.FAILED, JobState.CANCELLED},
        JobState.COMPLETED: {JobState.RELEASED},
        JobState.FAILED: {JobState.RELEASED},
        JobState.CANCELLED: {JobState.RELEASED},
        JobState.RELEASED: {JobState.QUEUED}, # Allowed only for recovery requeues
    }

    def __init__(self):
        self._state_listeners: List[Callable[[int, str, str, str], None]] = []

    def subscribe_state_changed(self, callback: Callable[[int, str, str, str], None]) -> None:
        """Register listeners (e.g. WebSocket publisher) for state change notifications"""
        self._state_listeners.append(callback)

    register_listener = subscribe_state_changed

    def _broadcast_state_change(self, job_id: int, from_state: str, to_state: str, reason: str) -> None:
        for cb in self._state_listeners:
            try:
                cb(job_id, from_state, to_state, reason)
            except Exception as e:
                logger.error(f"Error in state change listener: {e}", exc_info=True)

    def transition_job_state(
        self,
        session: Session,
        job_id: int,
        to_state: JobState,
        actor: str,
        reason: Optional[str] = None
    ) -> Job:
        """
        Validates and transitions a job to a new state.
        Enforces FSM constraints and appends to job_state_history.
        """
        job = session.query(Job).filter(Job.job_id == job_id).first()
        if not job:
            raise ValueError(f"Job ID {job_id} does not exist.")

        from_state = JobState(job.state)

        # Requeue guard: only permit released -> queued if retries <= 2
        if from_state == JobState.RELEASED and to_state == JobState.QUEUED:
            if job.retry_count > 2:
                raise InvalidStateTransitionError(
                    f"Job {job_id} has exhausted maximum recovery retries ({job.retry_count}/2)."
                )

        # Validate transition against legal map
        allowed = self.PERMITTED_TRANSITIONS.get(from_state, set())
        if to_state not in allowed:
            raise InvalidStateTransitionError(
                f"Illegal state transition from '{from_state}' to '{to_state}' for job {job_id}."
            )

        # Mutate job state
        job.state = to_state.value
        job.updated_at = datetime.now(timezone.utc)

        # Append to immutable job_state_history
        history = JobStateHistory(
            job_id=job_id,
            from_state=from_state.value,
            to_state=to_state.value,
            reason=reason or f"Transition to {to_state.value}",
            actor=actor,
            at=datetime.now(timezone.utc)
        )
        session.add(history)
        session.commit()

        # Notify listeners
        self._broadcast_state_change(job_id, from_state.value, to_state.value, reason or "")

        return job

state_service = StateTrackingService()
