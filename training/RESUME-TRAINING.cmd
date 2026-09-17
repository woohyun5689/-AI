@echo off
cd /d "%~dp0.."
set PYTHONUTF8=1
if exist work\training-pilot\run-001\STOP del work\training-pilot\run-001\STOP
work\training-venv\Scripts\python.exe -u training\train_pilot.py --resume
pause
