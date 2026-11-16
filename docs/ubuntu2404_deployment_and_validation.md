# Ubuntu 24.04 Reference Deployment & Environment Validation Guide

> **Semester Project — Team 10 (Theme 11)**  
> **Primary Reference Operating System:** Ubuntu 24.04 LTS (Noble Numbat), Linux Kernel 6.8+  
> **Database:** PostgreSQL 16 (Row-Level Locking with `SELECT FOR UPDATE`)  
> **Worker Isolation Runtime:** Docker Engine 26+ / Linux cgroups v2  

---

## 1. Operating System & Kernel Baseline

In accordance with project requirements, the authoritative target production environment is **Ubuntu 24.04 LTS**.
Ubuntu 24.04 defaults to **Linux cgroups v2 unified hierarchy** (`/sys/fs/cgroup`), providing native kernel-level enforcement for:
1. **CPU Bandwidth (`cpu.max`):** Quota and period specification (e.g. `100000 100000` for 1000 millicores).
2. **Physical RAM Bounding (`memory.max`):** Strictly caps container/process memory, with swap disabled (`memory.swap.max = 0`) to trigger kernel OOM events rather than host swapping.
3. **Process Count / Fork-Bomb Defense (`pids.max = 64`):** Caps the maximum number of simultaneous processes and threads that untrusted user code can spawn.
4. **Network Isolation (`--network=none`):** Untrusted workloads cannot open sockets, call external URLs, or communicate with the PostgreSQL database.
5. **Read-Only Root Filesystem (`--read-only`):** Disallows modifying host filesystem binaries or libraries.

---

## 2. Automated Setup on Ubuntu 24.04

To initialize a clean Ubuntu 24.04 server, run the pre-configured script:
```bash
chmod +x scripts/ubuntu2404_setup.sh
./scripts/ubuntu2404_setup.sh
```

### Manual Step-by-Step Instructions

#### A. Linux cgroups v2 Delegation
Check cgroups v2 availability:
```bash
cat /sys/fs/cgroup/cgroup.controllers
# Output: cpuset cpu io memory pids
```
Enable controller delegation to non-root users:
```bash
sudo mkdir -p /sys/fs/cgroup/cro_jobs
echo "+cpu +memory +pids" | sudo tee /sys/fs/cgroup/cgroup.subtree_control
sudo chown -R $USER:$USER /sys/fs/cgroup/cro_jobs
```

#### B. Docker Engine Installation
Install Docker CE on Ubuntu 24.04:
```bash
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker $USER
newgrp docker
# Pre-pull worker base image
docker pull python:3.11-slim
```

#### C. PostgreSQL 16 Configuration
Install and start PostgreSQL:
```bash
sudo apt-get install -y postgresql postgresql-contrib libpq-dev
sudo systemctl enable --now postgresql

# Create Database and Dedicated User
sudo -u postgres psql -c "CREATE USER cro_user WITH PASSWORD 'cro_password';"
sudo -u postgres psql -c "CREATE DATABASE cro_db OWNER cro_user;"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE cro_db TO cro_user;"
```

#### D. Python 3.12+ Backend Environment
```bash
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r backend/requirements.txt
```

#### E. React Frontend Production Build
```bash
cd frontend
npm install
npm run build
cd ..
```

---

## 3. Environment Parity: Ubuntu 24.04 vs. Windows Local Dev

| Feature | Ubuntu 24.04 (Authoritative Target) | Windows x86_64 (Dev Environment) |
|---|---|---|
| **Worker Isolation** | **Docker Engine / Linux cgroups v2** (`--network none`, `pids.max=64`, `memory.max`) | Process-group isolation (`taskkill /F /T`), wall-clock timer |
| **Concurrency Locking** | **PostgreSQL 16** `SELECT FOR UPDATE` on `resources` table rows | SQLite application-level mutex (Fallback mode) |
| **Process Termination** | `cgroup.kill = 1` / `os.killpg(SIGKILL)` / `docker rm -f` | Windows Job Objects / `taskkill /F /T` |
| **Host Memory Inspection** | Native `/proc/meminfo` (`MemAvailable:`) | Windows `ctypes.windll.kernel32.GlobalMemoryStatusEx` |
| **Compilation Pipeline** | `gcc -O2 -Wall solution.c -o solution_bin` | `gcc -O2 -Wall solution.c -o solution_bin.exe` |

---

## 4. Running the Full System on Ubuntu 24.04

```bash
# 1. Export Environment Variables
export DATABASE_URL_SYNC=postgresql+psycopg2://cro_user:cro_password@localhost:5432/cro_db
export DATABASE_URL=postgresql+asyncpg://cro_user:cro_password@localhost:5432/cro_db
export EXECUTION_BACKEND=docker

# 2. Run Test Suite with Live PostgreSQL Row Locking
python -m pytest backend/tests -v

# 3. Start Orchestration API Server
uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000
```
