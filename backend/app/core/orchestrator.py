"""
System Orchestrator: Multi-Engine Coordinator
Binds E1 (Execution), E2 (Scheduling), E3 (Allocation), and E4 (Monitoring & Recovery)
into a unified single-host modular runtime.
"""
import asyncio
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Optional, Dict, Any

from app.core.config import settings
from app.core.database import SessionLocalSync
from app.core.websocket_hub import ws_manager

# Engines
from app.engines.e3_allocation.service import e3_service
from app.engines.e3_allocation.schemas import CapacitySnapshot
from app.engines.e2_scheduling.scheduler import e2_scheduler
from app.engines.e2_scheduling.queue_manager import QueueManager
from app.engines.e1_execution.supervisor import worker_supervisor
from app.engines.e1_execution.stop_confirm import stop_and_confirm_manager
from app.engines.e1_execution.evaluator import code_evaluator
from app.engines.e1_execution.schemas import ExecutionLimits
from app.engines.e4_monitoring.auth_service import auth_service
from app.engines.e4_monitoring.state_service import state_service
from app.engines.e4_monitoring.heartbeat_service import heartbeat_service
from app.engines.e4_monitoring.recovery_coordinator import recovery_coordinator
from app.engines.e4_monitoring.host_health import host_health_guard
from app.models.jobs import Job

logger = logging.getLogger("cro.orchestrator")

class SystemOrchestrator:
    """
    Central orchestration coordinator for Team 10 Single-Host Modular Platform.
    """
    def __init__(self):
        self.e3 = e3_service
        self.e2 = e2_scheduler
        self.e1_supervisor = worker_supervisor
        self.e1_stop = stop_and_confirm_manager
        self.e1_eval = code_evaluator
        self.e4_auth = auth_service
        self.e4_state = state_service
        self.e4_heartbeat = heartbeat_service
        self.e4_recovery = recovery_coordinator
        self.e4_health = host_health_guard

        self._running = False
        self._threads: list[threading.Thread] = []
        self._admission_event = threading.Event()
        self._executor_lock = threading.Lock()

        # Connect inter-engine hooks
        self._setup_inter_engine_wiring()

    def _setup_inter_engine_wiring(self):
        # 1. When E3 capacity changes -> notify E2 & broadcast capacity via WebSocket
        self.e3.register_capacity_listener(self._on_capacity_changed)

        # 2. When E4 state changes -> broadcast job_state via WebSocket
        self.e4_state.register_listener(self._on_state_changed)

        # 3. When E4 recovery events occur -> broadcast recovery_event via WebSocket
        self.e4_recovery.register_recovery_listener(self._on_recovery_event)

        # 4. Wire E4 recovery engine callbacks to E1 stop, E3 release, and E2 requeue
        self.e4_recovery.register_engine_callbacks(
            stop_worker_fn=lambda j_id: self.e1_stop.stop_and_confirm(j_id),
            release_resources_fn=lambda sess, j_id: self.e3.release(sess, j_id),
            requeue_job_fn=lambda j_id: self._requeue_job_into_e2(j_id)
        )

        # 5. Connect E2 dispatch handler to E1 execution launcher
        self.e2.register_dispatch_handler(self._on_job_dispatched)

    def _requeue_job_into_e2(self, job_id: int) -> bool:
        with SessionLocalSync() as session:
            success = self.e2.requeue_job(session, job_id)
            if success:
                self._admission_event.set()
            return success

    def _on_capacity_changed(self):
        """Called whenever E3 allocation or release commits"""
        # Trigger E2 scheduler check
        self._admission_event.set()

        # Broadcast capacity telemetry to WebSocket using real DB resource totals
        try:
            import os
            from app.core.hardware import hardware_detector
            hide_gpus = (
                os.getenv("CAPACITY_MODE", "real_hardware").lower() == "real_hardware"
                and len(hardware_detector.get_hardware_info().gpus) == 0
            )
            with SessionLocalSync() as session:
                snapshot = self.e3.get_capacity_snapshot(session)
                data = {
                    "cpu": {
                        "total": snapshot.total_cpu_milli,
                        "reserved": snapshot.reserved_cpu_milli,
                        "allocated": snapshot.allocated_cpu_milli,
                        "free": snapshot.free_cpu_milli
                    },
                    "ram": {
                        "total": snapshot.total_ram_mib,
                        "reserved": snapshot.reserved_ram_mib,
                        "allocated": snapshot.allocated_ram_mib,
                        "free": snapshot.free_ram_mib
                    },
                    "gpus": [] if hide_gpus else [
                        {
                            "gpu_index": g.gpu_index,
                            "total": g.total_mib,
                            "reserved": g.reserved_mib,
                            "allocated": g.allocated_mib,
                            "free": g.free_mib
                        }
                        for g in snapshot.gpus
                    ]
                }
                ws_manager.broadcast_sync("capacity", data)
        except Exception as e:
            logger.error(f"Error broadcasting capacity snapshot: {e}")

    def _on_state_changed(self, job_id: int, from_state: str, to_state: str, reason: str):
        """Called whenever a job transitions between states"""
        try:
            with SessionLocalSync() as session:
                job = session.query(Job).filter(Job.job_id == job_id).first()
                user_id = job.user_id if job else "unknown"

            data = {
                "job_id": job_id,
                "user_id": user_id,
                "from_state": from_state,
                "to_state": to_state,
                "reason": reason,
                "at": datetime.now(timezone.utc).isoformat()
            }
            ws_manager.broadcast_sync("job_state", data)
        except Exception as e:
            logger.error(f"Error broadcasting job state change: {e}")

    def _on_recovery_event(self, data: dict):
        """Called on worker failure recovery"""
        ws_manager.broadcast_sync("recovery_event", data)

    def _on_job_dispatched(self, job_id: int, allocation_id: int, dispatch_info: dict):
        """
        Admitted job has been allocated resources by E3.
        Asynchronously launches E1 worker supervisor.
        """
        thread = threading.Thread(
            target=self._run_job_worker,
            args=(job_id, allocation_id, dispatch_info),
            daemon=True,
            name=f"WorkerRunner-{job_id}"
        )
        thread.start()

    def _run_job_worker(self, job_id: int, allocation_id: int, dispatch_info: dict):
        """Runs isolated execution for an allocated job"""
        with SessionLocalSync() as session:
            job = session.query(Job).filter(Job.job_id == job_id).first()
            if not job:
                logger.error(f"Worker cannot run: Job {job_id} not found")
                return

            payload_path = job.payload_path or ""
            limits = ExecutionLimits(
                cpu_milli=dispatch_info["cpu_milli"],
                ram_mib=dispatch_info["ram_mib"],
                gpu_index=dispatch_info["gpu_index"],
                time_limit_s=dispatch_info["time_limit_s"]
            )

            try:
                summary = self.e1_supervisor.execute_job(
                    session=session,
                    job_id=job_id,
                    allocation_id=allocation_id,
                    limits=limits,
                    payload_path=payload_path
                )
                logger.info(f"Execution completed for Job {job_id}: {summary.verdict}")
            except Exception as e:
                logger.error(f"Execution error for Job {job_id}: {e}", exc_info=True)
                try:
                    session.rollback()
                except Exception:
                    pass
                try:
                    with SessionLocalSync() as recovery_session:
                        from app.engines.e4_monitoring.schemas import JobState
                        self.e4_state.transition_job_state(
                            session=recovery_session,
                            job_id=job_id,
                            to_state=JobState.FAILED,
                            actor="system:supervisor",
                            reason=f"Execution error: {str(e)[:120]}"
                        )
                        self.e3.release(recovery_session, job_id)
                except Exception as cleanup_err:
                    logger.error(f"Failed to clean up job {job_id} after execution error: {cleanup_err}")
            finally:
                # Guarantee next queued job wakes immediately once worker finishes or cleans up
                self._admission_event.set()

    # ================= Background Service Loops =================

    def _rehydrate_queue_on_startup(self):
        """Reconciles any admitted-without-allocation jobs and rehydrates queued jobs into E2."""
        try:
            with SessionLocalSync() as session:
                stuck_admitted = session.query(Job).filter(Job.state == "admitted").all()
                for sj in stuck_admitted:
                    sj.state = "queued"
                if stuck_admitted:
                    session.commit()
                added = self.e2.sync_queued_jobs_from_db(session)
                if added > 0:
                    logger.info(f"Rehydrated {added} queued jobs from database on startup.")
        except Exception as e:
            logger.error(f"Queue rehydration error: {e}", exc_info=True)

    def start(self):
        """Starts background loops: admission cycle, heartbeat sweep, health check"""
        if self._running:
            return
        self._running = True
        self._rehydrate_queue_on_startup()

        # Loop 1: Admission Cycle (ticks every 500ms or when capacity changes)
        t_admission = threading.Thread(target=self._admission_loop, daemon=True, name="AdmissionCycleLoop")
        t_admission.start()
        self._threads.append(t_admission)

        # Loop 2: Heartbeat & Worker Loss Sweep (ticks every 2.0s)
        t_heartbeat = threading.Thread(target=self._heartbeat_sweep_loop, daemon=True, name="HeartbeatSweepLoop")
        t_heartbeat.start()
        self._threads.append(t_heartbeat)

        # Loop 3: Host Health Monitor (ticks every 5.0s)
        t_health = threading.Thread(target=self._host_health_loop, daemon=True, name="HostHealthLoop")
        t_health.start()
        self._threads.append(t_health)

        logger.info("System Orchestrator background services started.")

    def stop(self):
        """Stops background loops"""
        self._running = False
        self._admission_event.set()
        logger.info("System Orchestrator background services stopped.")

    def _admission_loop(self):
        logger.info("Admission cycle loop started (500ms cycle).")
        tick_count = 0
        while self._running:
            try:
                self._admission_event.wait(timeout=0.5)
                self._admission_event.clear()
                tick_count += 1

                # Periodically ensure DB queued jobs and in-memory QueueManager stay strictly synchronized
                if tick_count % 4 == 0:
                    try:
                        with SessionLocalSync() as sync_session:
                            self.e2.sync_queued_jobs_from_db(sync_session)
                    except Exception as sync_err:
                        logger.warning(f"Periodic queue sync warning: {sync_err}")

                # Open a fresh SQLite/Postgres transaction per admission attempt (prevents stale snapshots)
                max_batch = 64
                for _ in range(max_batch):
                    if not self._running:
                        break
                    with SessionLocalSync() as session:
                        admitted_job_id = self.e2.run_admission_cycle(session)
                        if not admitted_job_id:
                            break
            except Exception as e:
                logger.error(f"Error in admission loop: {e}", exc_info=True)
                time.sleep(0.5)

    def _heartbeat_sweep_loop(self):
        logger.info(f"Heartbeat sweep loop started ({settings.LIVENESS_SWEEP_INTERVAL_SECONDS}s cycle, {settings.WORKER_LOST_TIMEOUT_SECONDS}s loss threshold).")
        while self._running:
            try:
                time.sleep(settings.LIVENESS_SWEEP_INTERVAL_SECONDS)
                with SessionLocalSync() as session:
                    lost_workers = self.e4_heartbeat.sweep_lost_workers(session)
                    for worker in lost_workers:
                        logger.warning(
                            f"Worker lost: attempt_id={worker.attempt_id}, job_id={worker.job_id}. "
                            f"Triggering recovery workflow."
                        )
                        self.e4_recovery.recover_failed_worker(
                            session=session,
                            attempt_id=worker.attempt_id,
                            job_id=worker.job_id
                        )
            except Exception as e:
                logger.error(f"Error in heartbeat sweep loop: {e}", exc_info=True)

    def _host_health_loop(self):
        logger.info("Host health monitor loop started (5.0s cycle).")
        while self._running:
            try:
                time.sleep(5.0)
                # Check host memory health
                is_healthy, reason = self.e4_health.check_host_health()
                if not is_healthy and not self.e4_health.is_admission_paused():
                    self.e4_health.pause_admission(reason=reason, actor="system:host_health")
                elif is_healthy and self.e4_health.is_admission_paused() and self.e4_health.get_pause_reason().startswith("Host RAM"):
                    self.e4_health.resume_admission(actor="system:host_health")
            except Exception as e:
                logger.error(f"Error in host health loop: {e}", exc_info=True)

system_orchestrator = SystemOrchestrator()
