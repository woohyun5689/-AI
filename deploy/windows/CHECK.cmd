@echo off
setlocal
cd /d "%~dp0"
node deploy/windows/doctor.mjs --http
set "exitCode=%errorlevel%"
pause
exit /b %exitCode%
