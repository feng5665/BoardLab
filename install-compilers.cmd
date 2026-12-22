@rem SPDX-License-Identifier: MIT
@echo off
setlocal
cd /d "%~dp0"
if exist node.exe (
  .\node.exe scripts\setup.mjs toolchains
) else (
  python scripts\build.py toolchains
)
if errorlevel 1 (
  if not defined CI pause
  exit /b 1
)
