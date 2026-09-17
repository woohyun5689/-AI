@echo off
cd /d "%~dp0.."
if not exist work\training-pilot\run-001 mkdir work\training-pilot\run-001
echo stop>work\training-pilot\run-001\STOP
echo Stop requested. The trainer saves a checkpoint after its current optimizer step.
pause
