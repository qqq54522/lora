@echo off
chcp 65001 >nul 2>&1
title LoRA Trainer
echo.
echo   +------------------------------------------+
echo   ^|   LoRA Trainer - Starting Server...       ^|
echo   +------------------------------------------+
echo.

cd /d "%~dp0"

node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo   [ERROR] Node.js not found!
    echo   Please install Node.js from https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo   Node.js found:
node --version
echo.

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    echo   Releasing port 3000, killing PID %%a...
    taskkill /PID %%a /F >nul 2>&1
)

echo   Starting server...
echo   Close this window to stop the server.
echo.
node server.js

echo.
echo   Server stopped.
echo.
pause
