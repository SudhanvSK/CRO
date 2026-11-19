@echo off
title CRO Central Server Backend
echo ========================================================
echo Starting CRO Central Server Engine (Port 8000)...
echo ========================================================

where python >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Python is not found in PATH!
    echo Please install Python 3.10+ and check "Add Python to PATH".
    pause
    exit /b 1
)

python -m uvicorn app.main:app --app-dir backend --host 0.0.0.0 --port 8000 --reload --reload-dir backend
pause
