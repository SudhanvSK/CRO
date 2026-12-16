"""
E2 Workload Validation and Need Class Derivation
Authoritative owner: Sudhanv Kulkarni (01FE24BCS114)
"""
from datetime import datetime, timezone
from typing import Tuple, Optional, Dict
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.jobs import WorkloadType, LabSession
from app.models.resources import Resource
from app.engines.e2_scheduling.schemas import WorkloadSubmission

class ValidationError(Exception):
    def __init__(self, field: str, message: str):
        super().__init__(f"Validation failed for field '{field}': {message}")
        self.field = field
        self.message = message

class WorkloadValidator:
    @staticmethod
    def validate_and_derive_need_class(
        session: Session, submission: WorkloadSubmission
    ) -> Tuple[WorkloadType, int]:
        """
        Validates workload parameters against type bounds and host limits.
        Derives need_class (1 to 5) based on active lab sessions.
        """
        # 1. Verify workload type exists
        wt = session.query(WorkloadType).filter(
            WorkloadType.type_code == submission.workload_type
        ).first()

        if not wt:
            raise ValidationError("workload_type", f"Unknown workload type '{submission.workload_type}'")

        # 2. Verify CPU bounds
        # Host allocatable max: 32000 - 10% = 28800
        max_host_cpu = int(settings.TOTAL_CPU_MILLI * (1 - settings.HOST_RESERVE_PERCENT / 100))
        effective_max_cpu = min(wt.max_cpu_milli, max_host_cpu)
        if submission.cpu_milli <= 0 or submission.cpu_milli > effective_max_cpu:
            raise ValidationError(
                "cpu_milli", 
                f"Requested CPU ({submission.cpu_milli} millicores) must be between 1 and {effective_max_cpu}"
            )

        # 3. Verify RAM bounds
        # Host allocatable max: 131072 - 10% = 117964
        max_host_ram = int(settings.TOTAL_RAM_MIB * (1 - settings.HOST_RESERVE_PERCENT / 100))
        effective_max_ram = min(wt.max_ram_mib, max_host_ram)
        if submission.ram_mib <= 0 or submission.ram_mib > effective_max_ram:
            raise ValidationError(
                "ram_mib", 
                f"Requested RAM ({submission.ram_mib} MiB) must be between 1 and {effective_max_ram}"
            )

        # 4. Verify VRAM bounds (single GPU limit)
        vram_rows = session.query(Resource).filter(Resource.kind == "vram").all()
        if vram_rows:
            max_gpu_vram = max(max(0, r.total - r.reserved) for r in vram_rows)
        else:
            max_gpu_vram = int(settings.GPU_VRAM_MIB * (1 - settings.HOST_RESERVE_PERCENT / 100))

        lab_session = None
        if submission.lab_session_id:
            lab_session = session.query(LabSession).filter(
                LabSession.lab_session_id == submission.lab_session_id
            ).first()

        sess_vram_limit = int(getattr(lab_session, "vram_mib", 0) or 0) if lab_session else 0
        if sess_vram_limit > 0:
            effective_max_vram = min(max_gpu_vram, sess_vram_limit)
        else:
            effective_max_vram = min(wt.max_vram_mib, max_gpu_vram)

        if submission.vram_mib < 0 or submission.vram_mib > effective_max_vram:
            raise ValidationError(
                "vram_mib", 
                f"Requested VRAM ({submission.vram_mib} MiB) must be between 0 and {effective_max_vram}"
            )

        # 5. Verify time limit bounds
        if submission.time_limit_s <= 0 or submission.time_limit_s > wt.max_time_limit_s:
            raise ValidationError(
                "time_limit_s", 
                f"Time limit ({submission.time_limit_s}s) must be between 1 and {wt.max_time_limit_s}s"
            )

        # 6. Derive Need Class (BR-08)
        now = datetime.now(timezone.utc)
        
        # Differentiate evaluation submissions (Class 1) vs interactive/normal runs (Class 2)
        if submission.problem_id is not None:
            need_class = 1  # Evaluation code submission: Priority 1
        elif wt.type_code == "code_eval":
            need_class = 2  # Normal interactive code run: Priority 2
        else:
            need_class = wt.default_need_class

        if submission.lab_session_id:
            if lab_session:
                opens = lab_session.opens_at
                if opens.tzinfo is None:
                    opens = opens.replace(tzinfo=timezone.utc)
                closes = lab_session.closes_at
                if closes.tzinfo is None:
                    closes = closes.replace(tzinfo=timezone.utc)

                if opens <= now <= closes:
                    if lab_session.kind == "exam":
                        need_class = 1 # Exam: Highest priority
                    elif lab_session.kind == "lab":
                        need_class = 2 # Scheduled Lab: Priority 2

                # Enforce strict session resource ceiling so un-admittable jobs are caught at submit time
                sess_cpu = getattr(lab_session, "cpu_milli", None)
                sess_ram = getattr(lab_session, "ram_mib", None)
                if sess_cpu and submission.cpu_milli > sess_cpu:
                    raise ValidationError(
                        "cpu_milli",
                        f"Requested CPU ({submission.cpu_milli}m) exceeds lab session limit ({sess_cpu}m)"
                    )
                if sess_ram and submission.ram_mib > sess_ram:
                    raise ValidationError(
                        "ram_mib",
                        f"Requested RAM ({submission.ram_mib} MiB) exceeds lab session memory limit ({sess_ram} MiB)"
                    )

        return wt, need_class

validator = WorkloadValidator()
