@echo off
title MISTER SMART Website - Always Ready Local Server
cd /d "%~dp0mister-smart-website"

echo Cleaning port 3000 if busy...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do taskkill /F /PID %%a >nul 2>&1

echo Starting MISTER SMART Local Server (Fast Turbopack Mode)...
start "" /b cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3000/ar && start http://localhost:3000/ar/admin"
call npm.cmd run dev
pause
