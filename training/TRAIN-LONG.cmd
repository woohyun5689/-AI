@echo off
cd /d "%~dp0.."
"work\training-venv\Scripts\python.exe" -u training\train_pilot.py --steps 16 --max-length 2048 --data-dir work/training-long/data --output-dir work/training-long/run-001 --status-file outputs/training-long-status.json --initial-adapter work/training-pilot/run-001/checkpoint-0064
pause
