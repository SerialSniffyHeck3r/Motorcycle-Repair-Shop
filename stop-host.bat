@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0host-workshop.ps1" -Action Stop
set "WORKSHOP_RESULT=%ERRORLEVEL%"
if not "%WORKSHOP_RESULT%"=="0" pause
exit /b %WORKSHOP_RESULT%
