@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
title NotebookLM Studio Dashboard
echo Starting NotebookLM Studio Dashboard...
cd /d "%~dp0"

where python >nul 2>&1
if %errorlevel% equ 0 (
    python --version >nul 2>&1
    if %errorlevel% equ 0 (
        python -B server.py
        goto :done
    )
)

where py >nul 2>&1
if %errorlevel% equ 0 (
    py -3 -B server.py
    goto :done
)

echo [ERROR] Python 3 was not found. Please install Python 3 from python.org and try again.

:done
pause
