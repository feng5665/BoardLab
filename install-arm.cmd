@rem SPDX-License-Identifier: MIT
@echo off
setlocal
cd /d "%~dp0"
if exist node.exe (
  .\node.exe scripts\setup.mjs arm
) else (
  python scripts\build.py arm
)
if errorlevel 1 (
  if not defined CI pause
  exit /b 1
)
