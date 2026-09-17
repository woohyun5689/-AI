@echo off
setlocal
cd /d "%~dp0"
node deploy/windows/start.mjs
set "exitCode=%errorlevel%"
echo.
echo CodeCheck stopped. See logs and README.md. Keep this window open during manual runs.
pause
exit /b %exitCode%
