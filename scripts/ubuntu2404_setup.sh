#!/usr/bin/env bash
# ==============================================================================
# Computing Resource Allocation & Utilization Orchestration System
# Reference Deployment & Validation Setup Script for Ubuntu 24.04 LTS
# Team 10 (Theme 11)
# ==============================================================================
set -euo pipefail

echo "===================================================================="
echo "CRO Reference Deployment: Ubuntu 24.04 Setup & Environment Validation"
echo "===================================================================="

# 1. System Updates & Base Prerequisites
echo "[1/6] Installing system prerequisites..."
sudo apt-get update -y
sudo apt-get install -y \
    ca-certificates \
    curl \
    gnupg \
    lsb-release \
    build-essential \
    gcc \
    g++ \
    python3 \
    python3-pip \
    python3-venv \
    python3-dev \
    libpq-dev \
    cgroup-tools

# 2. Linux cgroups v2 Verification & Setup
echo "[2/6] Verifying Linux cgroups v2 hierarchy..."
if [ -f /sys/fs/cgroup/cgroup.controllers ]; then
    echo "Linux cgroups v2 is active."
    echo "Controllers available: $(cat /sys/fs/cgroup/cgroup.controllers)"
    # Enable controllers in root cgroup for subtree delegation
    sudo mkdir -p /sys/fs/cgroup/cro_jobs
    if grep -q "cpu" /sys/fs/cgroup/cgroup.controllers; then
        echo "+cpu +memory +pids" | sudo tee /sys/fs/cgroup/cgroup.subtree_control > /dev/null || true
    fi
    sudo chown -R "$USER:$USER" /sys/fs/cgroup/cro_jobs || true
else
    echo "WARNING: /sys/fs/cgroup/cgroup.controllers not found. Ensure kernel booted with systemd.unified_cgroup_hierarchy=1"
fi

# 3. Docker Engine Installation & Verification
echo "[3/6] Setting up Docker Engine (for worker sandboxing)..."
if ! command -v docker &> /dev/null; then
    sudo install -m 0755 -d /etc/apt/keyrings
    sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    sudo chmod a+r /etc/apt/keyrings/docker.asc
    echo \
      "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
      $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
      sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
    sudo apt-get update -y
    sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    sudo usermod -aG docker "$USER"
    sudo systemctl enable --now docker
else
    echo "Docker is already installed: $(docker --version)"
fi

# Pull the lightweight worker execution base image
sudo docker pull python:3.11-slim

# 4. PostgreSQL 16 Setup & Service Verification
echo "[4/6] Setting up PostgreSQL 16..."
if ! command -v psql &> /dev/null; then
    sudo apt-get install -y postgresql postgresql-contrib
    sudo systemctl enable --now postgresql
fi

echo "Configuring PostgreSQL database 'cro_db' and user 'cro_user'..."
sudo -u postgres psql -tc "SELECT 1 FROM pg_user WHERE usename = 'cro_user'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE USER cro_user WITH PASSWORD 'cro_password';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname = 'cro_db'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE DATABASE cro_db OWNER cro_user;"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE cro_db TO cro_user;"

# 5. Node.js 22 Setup (for React frontend build)
echo "[5/6] Setting up Node.js 22 LTS..."
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi
echo "Node version: $(node --version)"
echo "npm version: $(npm --version)"

# 6. Python Virtual Environment & Backend Dependencies
echo "[6/6] Installing Python backend dependencies..."
if [ ! -d "venv" ]; then
    python3 -m venv venv
fi
source venv/bin/activate
pip install --upgrade pip
pip install -r backend/requirements.txt

# Frontend build
echo "Building Frontend production bundle..."
cd frontend
npm install
npm run build
cd ..

echo "===================================================================="
echo "Ubuntu 24.04 Environment Setup Complete!"
echo "To run the system with PostgreSQL and Docker Sandbox on Ubuntu 24.04:"
echo "  1. source venv/bin/activate"
echo "  2. export DATABASE_URL_SYNC=postgresql+psycopg2://cro_user:cro_password@localhost:5432/cro_db"
echo "  3. export EXECUTION_BACKEND=docker"
echo "  4. python -m pytest backend/tests -v"
echo "===================================================================="
