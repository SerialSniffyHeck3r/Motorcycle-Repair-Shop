@echo off
rem Run on a different port with a separate SQLite file for training records.
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 or newer is required.
  pause
  exit /b 1
)
node "%~dp0server.mjs" --demo --open
if errorlevel 1 pause
