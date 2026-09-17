@echo off
setlocal
cd /d "%~dp0"
node deploy/windows/start-ai.mjs
pause
