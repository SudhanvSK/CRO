"""
End-to-End Pipeline & REST API Integration Tests
Tests Workflows 1-7 across E1, E2, E3, and E4 through the FastAPI TestClient.
"""
import os
import sys
import time
import pytest
from datetime import datetime, timezone, timedelta
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.core.config import settings
from app.core.database import Base, get_db, init_db
from app.core.orchestrator import system_orchestrator
from app.models.jobs import Job
from app.models.execution import Attempt, TestResult
from app.engines.e4_monitoring.schemas import JobState

@pytest.fixture(scope="module")
def client():
    """FastAPI TestClient fixture with initialized test database"""
    init_db()
    # Create client
    with TestClient(app) as test_client:
        yield test_client

def get_auth_token(client: TestClient, user_id: str, password: str) -> str:
    resp = client.post("/api/auth/login", json={"user_id": user_id, "password": password})
    assert resp.status_code == 200, f"Login failed for {user_id}: {resp.text}"
    return resp.json()["token"]

# ----------------- Tests -----------------

def test_auth_login_and_me(client: TestClient):
    """Verifies authentication, token issuance, and /me endpoint"""
    token = get_auth_token(client, "01FE24BCS114", "StudentPassword123")
    headers = {"Authorization": f"Bearer {token}"}

    resp = client.get("/api/auth/me", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["user_id"] == "01FE24BCS114"
    assert data["role"] == "student"

def test_rbac_security_rules(client: TestClient):
    """Verifies RBAC protection: students cannot call admin APIs or access other jobs"""
    student_token = get_auth_token(client, "01FE24BCS114", "StudentPassword123")
    headers = {"Authorization": f"Bearer {student_token}"}

    # Student trying admin policy update
    resp = client.put("/api/admin/policy", json={"policy": "fcfs"}, headers=headers)
    assert resp.status_code == 403

    # Student trying admission pause
    resp = client.post("/api/admin/admission/pause", json={"reason": "test"}, headers=headers)
    assert resp.status_code == 403

    # Unauthenticated request
    resp = client.get("/api/auth/me")
    assert resp.status_code == 401

def test_resources_and_queue_telemetry(client: TestClient):
    """Verifies /api/resources and /api/queue endpoints"""
    resp = client.get("/api/resources")
    assert resp.status_code == 200
    res_data = resp.json()["resources"]
    assert len(res_data) >= 4 # CPU, RAM, GPU 0, GPU 1

    cpu = next(r for r in res_data if r["kind"] == "cpu")
    assert cpu["total"] == 32000
    assert cpu["reserved"] == 3200

    q_resp = client.get("/api/queue")
    assert q_resp.status_code == 200
    q_data = q_resp.json()
    assert "active_policy" in q_data
    assert "admission_paused" in q_data

def test_workflow_1_normal_job_lifecycle(client: TestClient):
    """
    Workflow 1: Submit code eval job -> admit -> allocate -> execute -> complete -> release
    """
    token = get_auth_token(client, "01FE24BCS114", "StudentPassword123")
    headers = {"Authorization": f"Bearer {token}"}

    # Submit valid solution to Problem 1 (Addition of two numbers)
    c_code = """
#include <stdio.h>
int main() {
    int a, b;
    if (scanf("%d %d", &a, &b) == 2) {
        printf("%d\\n", a + b);
    }
    return 0;
}
"""
    submit_payload = {
        "workload_type": "code_eval",
        "problem_id": 1,
        "lab_session_id": 1,
        "cpu_milli": 1000,
        "ram_mib": 512,
        "vram_mib": 0,
        "time_limit_s": 5,
        "source_code": c_code
    }
    resp = client.post("/api/jobs", json=submit_payload, headers=headers)
    assert resp.status_code == 201
    job_id = resp.json()["job_id"]
    assert job_id > 0

    # Trigger orchestrator admission event and wait for execution to complete
    system_orchestrator._admission_event.set()

    # Poll job detail until released (max 10s)
    deadline = time.time() + 10.0
    final_job = None
    while time.time() < deadline:
        detail_resp = client.get(f"/api/jobs/{job_id}", headers=headers)
        assert detail_resp.status_code == 200
        data = detail_resp.json()
        if data["state"] == "released":
            final_job = data
            break
        time.sleep(0.3)

    assert final_job is not None, f"Job {job_id} did not reach released state within 10s"
    assert final_job["state"] == "released"

    # Verify state transitions recorded
    states_traversed = [h["to_state"] for h in final_job["history"]]
    assert "queued" in states_traversed
    assert "admitted" in states_traversed
    assert "allocated" in states_traversed
    assert "running" in states_traversed
    assert "completed" in states_traversed
    assert "released" in states_traversed

    # Verify attempt and test cases
    assert len(final_job["attempts"]) >= 1
    attempt = final_job["attempts"][0]
    assert attempt["verdict"] == "Accepted"
    assert len(attempt["test_results"]) == 2
    for tr in attempt["test_results"]:
        assert tr["verdict"] == "Accepted"

def test_workflow_2_timeout_termination(client: TestClient):
    """
    Workflow 2: Submit job with timeout violation -> supervisor terminates and releases
    """
    token = get_auth_token(client, "01FE24BCS114", "StudentPassword123")
    headers = {"Authorization": f"Bearer {token}"}

    # Python command that sleeps longer than 1 second time limit
    cmd = f'{sys.executable} -c "import time; time.sleep(10)"'
    submit_payload = {
        "workload_type": "cpu_intensive",
        "cpu_milli": 1000,
        "ram_mib": 512,
        "vram_mib": 0,
        "time_limit_s": 1,
        "command": cmd
    }
    resp = client.post("/api/jobs", json=submit_payload, headers=headers)
    assert resp.status_code == 201
    job_id = resp.json()["job_id"]

    system_orchestrator._admission_event.set()

    # Wait for completion/failure and release
    deadline = time.time() + 10.0
    final_job = None
    while time.time() < deadline:
        detail_resp = client.get(f"/api/jobs/{job_id}", headers=headers)
        if detail_resp.status_code == 200:
            data = detail_resp.json()
            if data["state"] == "released":
                final_job = data
                break
        time.sleep(0.3)

    assert final_job is not None
    states = [h["to_state"] for h in final_job["history"]]
    assert "failed" in states
    assert "released" in states
    assert final_job["attempts"][0]["verdict"] == "Time Limit Exceeded"

def test_workflow_4_cancel_queued_job(client: TestClient):
    """
    Workflow 4: Submit job while admission paused, then cancel it from queue
    """
    admin_token = get_auth_token(client, "admin", "AdminPassword123")
    student_token = get_auth_token(client, "01FE24BCS114", "StudentPassword123")

    # 1. Admin pauses admission
    pause_resp = client.post("/api/admin/admission/pause", headers={"Authorization": f"Bearer {admin_token}"})
    assert pause_resp.status_code == 200

    # 2. Student submits a job
    cmd = f'{sys.executable} -c "print(1)"'
    sub_resp = client.post(
        "/api/jobs",
        json={
            "workload_type": "cpu_intensive",
            "cpu_milli": 1000,
            "ram_mib": 512,
            "vram_mib": 0,
            "time_limit_s": 5,
            "command": cmd
        },
        headers={"Authorization": f"Bearer {student_token}"}
    )
    assert sub_resp.status_code == 201
    job_id = sub_resp.json()["job_id"]

    # 3. Student cancels the queued job
    cancel_resp = client.post(f"/api/jobs/{job_id}/cancel", headers={"Authorization": f"Bearer {student_token}"})
    assert cancel_resp.status_code == 200

    # 4. Verify state is cancelled
    detail_resp = client.get(f"/api/jobs/{job_id}", headers={"Authorization": f"Bearer {student_token}"})
    assert detail_resp.json()["state"] == "cancelled"

    # 5. Admin resumes admission
    client.post("/api/admin/admission/resume", headers={"Authorization": f"Bearer {admin_token}"})

def test_workflow_5_policy_and_reconciliation(client: TestClient):
    """
    Workflow 5: Admin switches policy, verifies queue status, runs reconciliation
    """
    admin_token = get_auth_token(client, "admin", "AdminPassword123")
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Switch to FCFS
    p_resp = client.put("/api/admin/policy", json={"policy": "fcfs"}, headers=admin_headers)
    assert p_resp.status_code == 200
    assert p_resp.json()["active_policy"] == "fcfs"

    # Verify queue returns FCFS
    q_resp = client.get("/api/queue")
    assert q_resp.json()["active_policy"] == "fcfs"

    # Switch back to Priority by Need
    p_resp2 = client.put("/api/admin/policy", json={"policy": "need_based_priority"}, headers=admin_headers)
    assert p_resp2.status_code == 200
    assert p_resp2.json()["active_policy"] == "need_based_priority"

    # Run allocation reconciliation
    rec_resp = client.get("/api/admin/reconcile", headers=admin_headers)
    assert rec_resp.status_code == 200
    assert rec_resp.json()["reconciled"] is True


def test_lab_session_gpu_vram_crud_and_validation(client: TestClient):
    """Verifies faculty can create and update lab sessions with GPU VRAM limits and per-job VRAM slices."""
    faculty_token = get_auth_token(client, "faculty1", "FacultyPassword123")
    headers = {"Authorization": f"Bearer {faculty_token}"}

    now = datetime.now(timezone.utc)
    create_resp = client.post(
        "/api/lab-sessions",
        json={
            "title": "GPU CUDA Lab",
            "kind": "exam",
            "opens_at": (now - timedelta(minutes=5)).isoformat(),
            "closes_at": (now + timedelta(hours=2)).isoformat(),
            "cpu_milli": 4000,
            "ram_mib": 4096,
            "vram_mib": 2048,
            "per_job_cpu_milli": 1000,
            "per_job_ram_mib": 1024,
            "per_job_vram_mib": 1024,
            "problem_ids": [1],
        },
        headers=headers,
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    assert created["vram_mib"] == 2048
    assert created["per_job_vram_mib"] == 1024
    sid = created["lab_session_id"]

    # Reject per_job_vram_mib > vram_mib
    bad_resp = client.put(
        f"/api/lab-sessions/{sid}",
        json={"per_job_vram_mib": 4096},
        headers=headers,
    )
    assert bad_resp.status_code == 400

    # Update GPU VRAM budget cleanly
    upd_resp = client.put(
        f"/api/lab-sessions/{sid}",
        json={"vram_mib": 4096, "per_job_vram_mib": 2048},
        headers=headers,
    )
    assert upd_resp.status_code == 200, upd_resp.text
    updated = upd_resp.json()
    assert updated["vram_mib"] == 4096
    assert updated["per_job_vram_mib"] == 2048

    # Cleanup
    del_resp = client.delete(f"/api/lab-sessions/{sid}", headers=headers)
    assert del_resp.status_code == 200
