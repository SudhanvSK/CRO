#!/usr/bin/env python3
"""
CRO Standalone Workload Client Dispatcher (For Remote Laptops & CLI)
Author: Team 10 (Computing Resource Orchestrator)

Usage from any laptop connected to the Central Server Wi-Fi:
  python scripts/submit_from_laptop.py --server http://192.168.29.184:8000 --type gpu_intensive --time-limit 60

Runs 100% with standard Python library (no 'pip install' needed on the client laptop).
"""
import sys
import os
import time
import json
import argparse
import urllib.request
import urllib.error
from datetime import datetime

# Embedded Standalone Google Colab-Style Hardware Stress Script
DEFAULT_WORKLOAD_PAYLOAD = """import sys, time, os, socket

print("=" * 65)
print("==> [CRO SANDBOX] GOOGLE COLAB COMPUTE WORKLOAD ENGINE")
print("=" * 65)

# 1. Hardware & Environment Inspection
print(f"[Runtime] Python: {sys.version.split()[0]} | Platform: {sys.platform}")
print(f"[Execution Node] Server Host: {socket.gethostname()} | Worker OS PID: {os.getpid()}")

has_torch = False
has_cuda = False
device_name = "Host CPU (Multi-threaded)"
try:
    import torch
    has_torch = True
    has_cuda = torch.cuda.is_available()
    device = torch.device("cuda" if has_cuda else "cpu")
    if has_cuda:
        device_name = f"NVIDIA GPU: {torch.cuda.get_device_name(0)}"
    print(f"[PyTorch] Version: {torch.__version__} | Target Device: {device} ({device_name})")
except Exception as e:
    print(f"[PyTorch] Not detected ({e}), utilizing standard NumPy/Math engine")

# 2. Activity / Workload Classes Specification (UCI HAR Standard)
CLASSES = ["WALKING", "WALKING_UPSTAIRS", "WALKING_DOWNSTAIRS", "SITTING", "STANDING", "LAYING"]
print(f"[Model Target] Activity Classes: {len(CLASSES)} ({CLASSES[0]}, {CLASSES[1]}...)")

# 3. Workload Benchmark Execution
print("\\n--> Commencing Hardware Compute & Memory Stress Test...")
start_time = time.time()
iterations = 0
total_flops = 0

if has_torch:
    import torch
    dim = 2048 if has_cuda else 1024
    print(f"--> Allocated Tensor Dimensions: [{dim} x {dim}] on {device}")
    a = torch.randn(dim, dim, device=device)
    b = torch.randn(dim, dim, device=device)
    
    t_bench = time.time()
    while time.time() - t_bench < 4.0:
        c = torch.matmul(a, b)
        a = torch.sin(c)
        iterations += 1
        total_flops += 2 * (dim ** 3)
        if has_cuda:
            torch.cuda.synchronize()
    elapsed = time.time() - t_bench
else:
    import math
    t_bench = time.time()
    while time.time() - t_bench < 4.0:
        _ = [math.sin(i) * math.cos(i) for i in range(100_000)]
        iterations += 1
        total_flops += 200_000
    elapsed = time.time() - t_bench

gflops = (total_flops * 1e-9) / max(elapsed, 0.001)

print("\\n" + "=" * 65)
print("==> WORKLOAD PERFORMANCE SUMMARY")
print("=" * 65)
print(f"Device Executed      : {device_name}")
print(f"Benchmark Duration   : {elapsed:.2f} s")
print(f"Completed Iterations : {iterations} passes")
print(f"Estimated Throughput : {gflops:.2f} GFLOPS ({gflops / 1000.0:.3f} TFLOPS)")
print("Status               : ACCEPTED / COMPLETED")
print("=" * 65)
"""

def get_client_ip() -> str:
    """Auto-detects the client laptop's active LAN IP on the local Wi-Fi network"""
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

def http_json(url: str, method: str = "GET", data: dict = None, token: str = None) -> dict:
    local_ip = get_client_ip()
    headers = {
        "Content-Type": "application/json",
        "X-Forwarded-For": local_ip,
        "X-Real-IP": local_ip,
        "X-Client-IP": local_ip
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            content = resp.read().decode("utf-8")
            return json.loads(content) if content else {}
    except urllib.error.HTTPError as e:
        err = e.read().decode("utf-8")
        try:
            return {"error": True, "status": e.code, "detail": json.loads(err)}
        except Exception:
            return {"error": True, "status": e.code, "detail": err}
    except Exception as e:
        return {"error": True, "status": 0, "detail": str(e)}

def main():
    parser = argparse.ArgumentParser(description="Submit Workload from Remote Laptop to CRO Server")
    parser.add_argument("--server", default="http://10.12.1.124:8000", help="Central Server URL (e.g. http://10.12.1.124:8000)")
    parser.add_argument("--user", default="01FE24BCS114", help="Student Username")
    parser.add_argument("--password", default="StudentPassword123", help="Student Password")
    parser.add_argument("--type", default="gpu_intensive", choices=["gpu_intensive", "cpu_intensive", "memory_intensive", "mixed"], help="Workload acceleration class")
    parser.add_argument("--cpu", type=int, default=2000, help="CPU milli (default: 2000 = 2 cores)")
    parser.add_argument("--ram", type=int, default=4096, help="RAM MiB (default: 4096 = 4GB)")
    parser.add_argument("--vram", type=int, default=0, help="GPU VRAM MiB (default: 0)")
    parser.add_argument("--time-limit", type=int, default=60, help="Max execution timeout limit in seconds (default: 60)")
    parser.add_argument("--file", default=None, help="Local Python script path to run in server sandbox")

    args = parser.parse_args()
    base_url = args.server.rstrip("/")

    print("=" * 65)
    print(" CRO REMOTE CLIENT DISPATCHER")
    print(f" Target Server : {base_url}")
    print(f" User Identity : {args.user}")
    print(f" Workload Type : {args.type} (Standalone Mode - No Test Cases)")
    print(f" Allocations   : {args.cpu} mCPU ({args.cpu/1000:.1f} Cores), {args.ram} MiB RAM, {args.vram} MiB VRAM")
    print(f" Timeout Limit : {args.time_limit} seconds (Anti-Starvation Protected)")
    print("=" * 65)

    # 1. Server Health Check
    print(f"\n[1/4] Probing server at {base_url}/api/system/info ...")
    info = http_json(f"{base_url}/api/system/info")
    if info.get("error"):
        print(f"[FAIL] Unable to connect to CRO Server: {info.get('detail')}")
        print("  --> Please ensure your laptop is connected to the same Wi-Fi network")
        print("  --> Check that the Host IP address is correct and port 8000 is reachable")
        sys.exit(1)
    print(f"  [OK] Connected to CRO Platform: {info.get('host_name')} ({info.get('total_cores')} Cores, {info.get('total_ram_mib')}M RAM)")

    # 2. Authentication
    print(f"\n[2/4] Authenticating as '{args.user}' ...")
    auth_resp = http_json(
        f"{base_url}/api/auth/login",
        method="POST",
        data={"username": args.user, "password": args.password}
    )
    if auth_resp.get("error"):
        print(f"[FAIL] Authentication rejected: {auth_resp.get('detail')}")
        sys.exit(1)
    
    token = auth_resp.get("access_token")
    user_info = auth_resp.get("user") or {}
    print(f"  [OK] Authenticated! User: {user_info.get('full_name', args.user)} (Role: {user_info.get('role', 'student')})")

    # 3. Read Source Code
    if args.file:
        try:
            with open(args.file, "r", encoding="utf-8") as f:
                code_payload = f.read()
            print(f"  [OK] Loaded custom workload script from '{args.file}' ({len(code_payload)} bytes)")
        except Exception as e:
            print(f"[FAIL] Cannot read script file '{args.file}': {e}")
            sys.exit(1)
    else:
        code_payload = DEFAULT_WORKLOAD_PAYLOAD
        print(f"  [OK] Using built-in PyTorch Hardware Stress & Benchmark script ({len(code_payload)} bytes)")

    # 4. Submit Standalone Workload (problem_id is explicitly None)
    print(f"\n[3/4] Dispatching workload to E2 Scheduling Queue...")
    submit_payload = {
        "workload_type": args.type,
        "problem_id": None, # Standalone execution without test cases
        "cpu_milli": args.cpu,
        "ram_mib": args.ram,
        "vram_mib": args.vram,
        "time_limit_s": args.time_limit,
        "source_code": code_payload,
        "client_ip": get_client_ip()
    }

    sub_resp = http_json(f"{base_url}/api/jobs", method="POST", data=submit_payload, token=token)
    if sub_resp.get("error"):
        print(f"[FAIL] Submission rejected by server: {sub_resp.get('detail')}")
        sys.exit(1)

    job_id = sub_resp.get("job_id")
    print(f"  [OK] Job #{job_id} Admitted! Initial State: {sub_resp.get('state').upper()} (Need Class {sub_resp.get('need_class')})")

    # 5. Real-Time Tracking & Telemetry
    print(f"\n[4/4] Tracking Job #{job_id} state transitions on server...")
    start_t = time.time()
    last_state = None
    poll_limit = args.time_limit + 20

    while time.time() - start_t < poll_limit:
        job_info = http_json(f"{base_url}/api/jobs/{job_id}", token=token)
        if job_info.get("error"):
            print(f"  [WARN] Error polling job status: {job_info.get('detail')}")
            time.sleep(1.0)
            continue

        state = job_info.get("state")
        if state != last_state:
            ts = datetime.now().strftime("%H:%M:%S")
            print(f"  [{ts}] -> STATE: {state.upper()}")
            last_state = state

        if state in ("completed", "failed", "cancelled", "released"):
            print(f"\n[DONE] Job #{job_id} reached terminal state: {state.upper()}")
            attempts = job_info.get("attempts", [])
            if attempts:
                att = attempts[-1]
                print(f"  - Verdict     : {att.get('verdict') or 'Accepted'}")
                print(f"  - End Reason  : {att.get('end_reason')}")
                if att.get("started_at") and att.get("ended_at"):
                    print(f"  - Duration    : {att.get('started_at')[11:19]} to {att.get('ended_at')[11:19]}")

                # Display captured stdout from server sandbox
                stdout = att.get("stdout")
                if stdout:
                    print("\n" + "=" * 65)
                    print("--> CAPTURED SANDBOX CONSOLE OUTPUT (STDOUT):")
                    print("=" * 65)
                    print(stdout.strip())
                    print("=" * 65)

                stderr = att.get("stderr")
                if stderr and stderr.strip():
                    print("\n" + "=" * 65)
                    print("--> CAPTURED SANDBOX STDERR:")
                    print("=" * 65)
                    print(stderr.strip())
                    print("=" * 65)
            break

        time.sleep(0.5)

    print("\nClient session finished.")

if __name__ == "__main__":
    main()
