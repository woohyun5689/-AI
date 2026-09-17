@echo off
cd /d "%~dp0.."
if not exist "work\training-venv\Scripts\python.exe" (
  echo Training Python environment not found. See training/README.md.
  pause
  exit /b 1
)
set CODECHECK_TEST_PROFILE=short
if exist "work\training-long\run-001\checkpoint-0016\complete.json" set CODECHECK_TEST_PROFILE=long
"work\training-venv\Scripts\python.exe" -u training\test_model.py
pause
