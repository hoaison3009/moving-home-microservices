@echo off
cd /d "%~dp0"
docker compose up -d --build
if errorlevel 1 goto done
docker compose exec -T gateway node scripts/ready.mjs
if errorlevel 1 goto done
start "" "http://localhost:5173"
:done
pause
