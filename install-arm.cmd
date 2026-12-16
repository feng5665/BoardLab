@rem SPDX-License-Identifier: MIT
@echo off
setlocal
cd /d "%~dp0"
python scripts\build.py arm
if errorlevel 1 exit /b 1
