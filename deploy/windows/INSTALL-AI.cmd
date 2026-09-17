@echo off
setlocal
cd /d "%~dp0"
node deploy/windows/install-ai.mjs
if errorlevel 1 goto failed
echo Service AI setup complete. Run START.cmd.
pause
exit /b 0
:failed
echo Service AI setup failed. Check the error above. Run INSTALL.cmd first if dependencies are missing.
pause
exit /b 1
