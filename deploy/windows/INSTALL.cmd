@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missingnode
where npm.cmd >nul 2>nul
if errorlevel 1 goto missingnode
node -e "const [a,b]=process.versions.node.split('.').map(Number); if(a<22||(a===22&&b<12)){console.error('Node.js 22.12+ is required');process.exit(1)}"
if errorlevel 1 goto failed
call npm.cmd ci --omit=dev
if errorlevel 1 goto failed
node deploy/windows/initialize.mjs
if errorlevel 1 goto failed
node --env-file=.env node_modules/playwright/cli.js install chromium
if errorlevel 1 goto failed
node deploy/windows/doctor.mjs --installation
if errorlevel 1 goto failed
echo.
echo Installation complete. Run START.cmd and configure your HTTPS reverse proxy.
pause
exit /b 0
:missingnode
echo Node.js with npm is missing. Install Node.js 22.12+ and reopen this file.
:failed
echo Installation failed. Read the error above. Existing .env and data are preserved.
pause
exit /b 1
