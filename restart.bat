@echo off
setlocal
set "RESTART_MODE=%~1"
if not defined RESTART_MODE (
  choice /C PG /N /M "[P] Restart PC pairing  [G] Restart Galaxy app"
  if errorlevel 3 exit /b 1
  if errorlevel 2 (
    set "RESTART_MODE=phone"
  ) else if errorlevel 1 (
    set "RESTART_MODE=pc"
  ) else (
    exit /b 1
  )
)
if "%~2"=="" (
  powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0restart-workshop.ps1" -Mode "%RESTART_MODE%"
) else (
  powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0restart-workshop.ps1" -Mode "%RESTART_MODE%" -Device "%~2"
)
set "RESTART_EXIT=%ERRORLEVEL%"
if not "%RESTART_EXIT%"=="0" pause
exit /b %RESTART_EXIT%
