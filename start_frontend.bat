@echo off
title CRO Frontend UI
echo ========================================================
echo Starting CRO React Frontend (Port 3000)...
echo ========================================================

where npm >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js / npm is not found in PATH!
    echo Please install Node.js 18+ or 20+ from https://nodejs.org/
    pause
    exit /b 1
)

cd frontend
if not exist node_modules (
    echo Installing npm dependencies for the first time...
    call npm install
)

call npm run dev -- --host 0.0.0.0
pause
