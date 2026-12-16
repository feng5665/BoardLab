@rem SPDX-License-Identifier: MIT
@echo off
cd /d "%~dp0"
if not exist BoardLab.exe call build.cmd
if not exist BoardLab.exe exit /b 1
start "" BoardLab.exe
