#!/usr/bin/env python3
"""
CRO Multi-Client Workload Simulator & CLI Client
Authoritative Component for Semester Project Demonstration (Team 10)

Enables demonstration of the Central Server / Multi-Client Orchestration architecture:
- Single-Laptop Demo: Run in Terminal 4 (Client A), Terminal 5 (Client B), Terminal 6 (Client C).
- Multi-Laptop Demo: Run directly on remote laptops connected to the central server via LAN Wi-Fi.

Communicates STRICTLY through the central server's HTTP REST API and WebSocket events.
"""
import sys
import os
import time
import json
import argparse
import urllib.request
import urllib.error
import urllib.parse
from datetime import datetime
from typing import Optional, Dict, Any, List

def get_client_ip() -> str:
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

def make_request(url: str, method: str = "GET", data: dict = None, token: str = None) -> dict:
    local_ip = get_client_ip()
    headers = {
        "Content-Type": "application/json",
        "X-Forwarded-For": local_ip,
        "X-Real-IP": local_ip,
        "X-Client-IP": local_ip
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"

    body = json.dumps(data).encode("utf-8") if data else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)

    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            content = resp.read().decode("utf-8")
            return json.loads(content) if content else {}
    except urllib.error.HTTPError as e:
        err_msg = e.read().decode("utf-8")
        try:
            return {"error": True, "status": e.code, "detail": json.loads(err_msg)}
        except Exception:
            return {"error": True, "status": e.code, "detail": err_msg}
    except Exception as e:
        return {"error": True, "status": 0, "detail": str(e)}

class CROClient:
    def __init__(self, server_url: str, client_id: str):
        self.server_url = server_url.rstrip("/")
        self.client_id = client_id
        self.token = None
        self.user_info = None
        self.server_info = None

    def discover_server(self) -> bool:
        print(f"\n[{self.client_id}] Probing Central Server: {self.server_url} ...")
        resp = make_request(f"{self.server_url}/api/system/info")
        if resp.get("error"):
            print(f"[{self.client_id}] [ERROR] Cannot reach Central Server at {self.server_url}")
            print(f"  Detail: {resp.get('detail')}")
            return False

        self.server_info = resp
        hw = resp.get("hardware", {})
        print(f"[{self.client_id}] [CONNECTED] Central Server Identified:")
        print(f"  - Server Hostname:     {resp.get('hostname')}")
        print(f"  - Server LAN IP:       {resp.get('lan_ip')}:{resp.get('server_port')}")
        print(f"  - Server OS:           {resp.get('operating_system')}")
        print(f"  - Capacity Mode:       {resp.get('capacity_mode')}")
        print(f"  - CPU Specs:           {hw.get('cpu_model')} ({hw.get('cpu_cores_logical')} logical cores)")
        print(f"  - Total Physical RAM:  {hw.get('total_ram_mib')} MiB (~{hw.get('total_ram_mib') // 1024} GB)")
        print(f"  - Available RAM:       {hw.get('available_ram_mib')} MiB")
        print(f"  - GPU Devices:         {hw.get('gpu_count')} detected")
        for g in hw.get("gpus", []):
            print(f"      GPU {g.get('index')}: {g.get('model')} ({g.get('total_vram_mib')} MiB VRAM)")
        return True

    def login(self, username: str = "01FE24BCS114", password: str = "StudentPassword123") -> bool:
        print(f"\n[{self.client_id}] Authenticating as '{username}' ...")
        payload = {"user_id": username, "password": password}
        resp = make_request(f"{self.server_url}/api/auth/login", method="POST", data=payload)

        if resp.get("error"):
            print(f"[{self.client_id}] [AUTH FAILED] {resp.get('detail')}")
            return False

        self.token = resp.get("token")
        self.user_info = resp.get("user") or resp
        full_name = self.user_info.get("full_name") or self.user_info.get("user_id") or username
        role = self.user_info.get("role") or "user"
        print(f"[{self.client_id}] [AUTH SUCCESS] Logged in as {full_name} (Role: {role})")
        return True

    def submit_workload(
        self, 
        workload_type: str = "cpu_intensive",
        cpu_milli: int = 1000,
        ram_mib: int = 512,
        vram_mib: int = 0,
        time_limit_s: int = 5,
        command: str = "python3 -c 'import time; time.sleep(1); print(\"Workload task complete\")'",
        problem_id: Optional[int] = None,
        source_code: Optional[str] = None
    ) -> Optional[int]:
        if not self.token:
            print(f"[{self.client_id}] Error: Must authenticate before submitting workload.")
            return None

        print(f"\n[{self.client_id}] Submitting Workload Request to Central Server:")
        print(f"  - Client ID:        {self.client_id}")
        print(f"  - Workload Type:    {workload_type}")
        print(f"  - Requested CPU:    {cpu_milli} mCPU ({cpu_milli / 1000.0:.1f} cores)")
        print(f"  - Requested RAM:    {ram_mib} MiB")
        print(f"  - Requested VRAM:   {vram_mib} MiB")
        print(f"  - Time Limit:       {time_limit_s} s")

        payload = {
            "workload_type": workload_type,
            "cpu_milli": cpu_milli,
            "ram_mib": ram_mib,
            "vram_mib": vram_mib,
            "time_limit_s": time_limit_s,
            "client_ip": get_client_ip()
        }

        if source_code:
            payload["source_code"] = source_code
            print(f"  - Payload Source:   Attached custom script ({len(source_code)} characters)")
        elif workload_type == "code_eval":
            payload["problem_id"] = problem_id or 1
            payload["source_code"] = (
                "import sys\n"
                "parts = sys.stdin.read().split()\n"
                "if len(parts) >= 2:\n"
                "    print(int(parts[0]) + int(parts[1]))\n"
            )
            print(f"  - Target Problem:   Problem #{payload['problem_id']} (Addition of Two Numbers)")
        else:
            payload["command"] = command
            print(f"  - Exec Command:     {command}")

        resp = make_request(f"{self.server_url}/api/jobs", method="POST", data=payload, token=self.token)
        if resp.get("error"):
            print(f"[{self.client_id}] [SUBMISSION REJECTED] {resp.get('detail')}")
            return None

        job_id = resp.get("job_id")
        state = resp.get("state")
        need_class = resp.get("need_class")
        print(f"[{self.client_id}] [SUBMISSION ACCEPTED] Central Server created Job #{job_id}")
        print(f"  - Initial State:    {state.upper()}")
        print(f"  - Need Class:       Class {need_class}")
        return job_id

    def track_job(self, job_id: int, poll_interval_s: float = 0.5, timeout_s: float = 30.0):
        print(f"\n[{self.client_id}] Tracking execution of Job #{job_id} on Central Server...")
        start_t = time.time()
        last_state = None

        while time.time() - start_t < timeout_s:
            resp = make_request(f"{self.server_url}/api/jobs/{job_id}", token=self.token)
            if resp.get("error"):
                print(f"[{self.client_id}] Error tracking job: {resp.get('detail')}")
                break

            current_state = resp.get("state")
            if current_state != last_state:
                timestamp = datetime.now().strftime("%H:%M:%S")
                print(f"  [{timestamp}] Job #{job_id} State Transition -> {current_state.upper()}")
                last_state = current_state

            if current_state in ("completed", "failed", "cancelled", "released"):
                print(f"\n[{self.client_id}] Job #{job_id} reached terminal state: {current_state.upper()}")
                attempts = resp.get("attempts", [])
                if attempts:
                    att = attempts[-1]
                    print(f"  - Execution Attempt: Attempt #{att.get('attempt_no')}")
                    print(f"  - Final Verdict:     {att.get('verdict') or 'Completed'}")
                    if att.get("ended_at") and att.get("started_at"):
                        print(f"  - Started At:        {att.get('started_at')}")
                        print(f"  - Ended At:          {att.get('ended_at')}")
                    test_results = att.get("test_results", [])
                    if test_results:
                        passed = len([t for t in test_results if t.get("verdict") == "Accepted"])
                        print(f"  - Test Cases:        {passed}/{len(test_results)} Passed (Accepted)")

                    # Print captured sandbox console output
                    if att.get("stdout"):
                        print(f"\n[{self.client_id}] --- Sandbox Output (stdout) ---")
                        print(att.get("stdout").strip())
                        print(f"[{self.client_id}] ---------------------------------")
                    if att.get("stderr"):
                        print(f"\n[{self.client_id}] --- Sandbox Output (stderr) ---")
                        print(att.get("stderr").strip())
                        print(f"[{self.client_id}] ---------------------------------")
                return current_state

            time.sleep(poll_interval_s)

        print(f"[{self.client_id}] Tracking timed out after {timeout_s}s.")
        return last_state

    def cancel_job(self, job_id: int) -> bool:
        print(f"\n[{self.client_id}] Requesting cancellation for Job #{job_id} ...")
        resp = make_request(f"{self.server_url}/api/jobs/{job_id}/cancel", method="POST", token=self.token)
        if resp.get("error"):
            print(f"[{self.client_id}] [CANCEL FAILED] {resp.get('detail')}")
            return False
        print(f"[{self.client_id}] [CANCEL SUCCESS] Job #{job_id} cancelled.")
        return True

def run_interactive_menu(client: CROClient):
    print("=" * 65)
    print(f"CRO CLIENT TERMINAL: {client.client_id}")
    print("=" * 65)

    while True:
        print("\nDemonstration Actions:")
        print("  1. Submit Preset A: Code Evaluation (Problem 1: Addition of Two Numbers)")
        print("  2. Submit Preset B: CPU-Intensive Compute Workload (1 Core, 512 MiB)")
        print("  3. Submit Preset C: Memory-Intensive Workload (2 Cores, 2048 MiB)")
        print("  4. Submit Preset D: GPU Workload (1000 mCPU, 2048 MiB, 2048 MiB VRAM)")
        print("  5. Submit Custom Workload")
        print("  6. View My Submitted Jobs")
        print("  7. Refresh Server System Info")
        print("  0. Exit Client Simulator")

        choice = input("\nSelect action (0-7): ").strip()
        if choice == "1":
            jid = client.submit_workload("code_eval", 1000, 512, 0, 5)
            if jid:
                client.track_job(jid)
        elif choice == "2":
            jid = client.submit_workload("cpu_intensive", 1000, 512, 0, 5)
            if jid:
                client.track_job(jid)
        elif choice == "3":
            jid = client.submit_workload("memory_intensive", 2000, 2048, 0, 8)
            if jid:
                client.track_job(jid)
        elif choice == "4":
            jid = client.submit_workload("gpu_intensive", 1000, 2048, 2048, 10)
            if jid:
                client.track_job(jid)
        elif choice == "5":
            try:
                wt = input("Workload Type (code_eval/cpu_intensive/memory_intensive/gpu_intensive) [code_eval]: ").strip() or "code_eval"
                cpu = int(input("Requested CPU (milli, e.g. 1000) [1000]: ").strip() or 1000)
                ram = int(input("Requested RAM (MiB, e.g. 512) [512]: ").strip() or 512)
                vram = int(input("Requested VRAM (MiB, e.g. 0) [0]: ").strip() or 0)
                t_lim = int(input("Time Limit (seconds) [5]: ").strip() or 5)
                jid = client.submit_workload(wt, cpu, ram, vram, t_lim)
                if jid:
                    client.track_job(jid)
            except ValueError:
                print("Invalid number input.")
        elif choice == "6":
            resp = make_request(f"{client.server_url}/api/jobs?owner=me", token=client.token)
            jobs = resp.get("jobs", [])
            uid = client.user_info.get("user_id") if client.user_info else "current_user"
            print(f"\nJobs Submitted by '{uid}' (Total: {len(jobs)}):")
            print(f"  {'Job ID':<8} {'Type':<16} {'State':<12} {'CPU':<8} {'RAM':<8} {'Client IP':<16} {'Submitted'}")
            print("  " + "-" * 75)
            for j in jobs[:10]:
                print(f"  #{j.get('job_id'):<7} {j.get('type_code'):<16} {j.get('state'):<12} {j.get('cpu_milli')}m {j.get('ram_mib')}M {j.get('client_ip') or 'local':<16} {j.get('submitted_at')[:19]}")
        elif choice == "7":
            client.discover_server()
        elif choice == "0":
            print(f"Exiting client simulator for {client.client_id}.")
            break

def main():
    parser = argparse.ArgumentParser(description="CRO Multi-Client Simulator & CLI Client")
    parser.add_argument("--server", default="http://127.0.0.1:8000", help="Central Server Base URL (e.g. http://192.168.1.10:8000)")
    parser.add_argument("--client-id", default="Client-A", help="Client Terminal ID (e.g. Client-A, Client-B, Laptop-2)")
    parser.add_argument("--user", default="01FE24BCS114", help="Student or Faculty User ID")
    parser.add_argument("--password", default="StudentPassword123", help="User Password")
    parser.add_argument("--auto-submit", action="store_true", help="Auto submit single job and track")
    parser.add_argument("--cpu", type=int, default=1000, help="CPU milli for auto submit")
    parser.add_argument("--ram", type=int, default=512, help="RAM MiB for auto submit")
    parser.add_argument("--vram", type=int, default=0, help="VRAM MiB for auto submit")
    parser.add_argument("--type", default="cpu_intensive", help="Workload type (cpu_intensive, gpu_intensive, memory_intensive, code_eval)")
    parser.add_argument("--time-limit", type=int, default=15, help="Time limit in seconds (default: 15)")
    parser.add_argument("--file", default=None, help="Path to Python script file to execute in server sandbox")
    parser.add_argument("--code", default=None, help="Inline Python source code string to execute in server sandbox")

    args = parser.parse_args()

    client = CROClient(server_url=args.server, client_id=args.client_id)
    if not client.discover_server():
        sys.exit(1)

    if not client.login(username=args.user, password=args.password):
        sys.exit(1)

    source_code = None
    if args.file:
        try:
            with open(args.file, "r", encoding="utf-8") as f:
                source_code = f.read()
            print(f"[{args.client_id}] Loaded payload script from '{args.file}' ({len(source_code)} bytes)")
        except Exception as e:
            print(f"[{args.client_id}] Error reading script file '{args.file}': {e}")
            sys.exit(1)
    elif args.code:
        source_code = args.code

    if args.auto_submit or source_code is not None:
        jid = client.submit_workload(
            workload_type=args.type,
            cpu_milli=args.cpu,
            ram_mib=args.ram,
            vram_mib=args.vram,
            time_limit_s=args.time_limit,
            source_code=source_code
        )
        if jid:
            client.track_job(jid, timeout_s=float(args.time_limit + 15))
    else:
        run_interactive_menu(client)

if __name__ == "__main__":
    main()
