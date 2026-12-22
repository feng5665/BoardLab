@rem SPDX-License-Identifier: MIT
@echo off
setlocal
cd /d "%~dp0"
if exist node.exe (
  .\node.exe scripts\setup.mjs esp
) else (
  python -B scripts\catalog.py --esp
)
if errorlevel 1 (
  if not defined CI pause
  exit /b 1
)
