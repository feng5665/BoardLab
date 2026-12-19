@echo off
cd /d "%~dp0"
python -B scripts\catalog.py --esp
if errorlevel 1 exit /b 1
