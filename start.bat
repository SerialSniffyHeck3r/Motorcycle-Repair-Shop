@echo off
setlocal
set "WORKSHOP_VIEW=Desk"
set "WORKSHOP_ACTION=Start"
if /I "%~1"=="--pair-phone" set "WORKSHOP_VIEW=Pair"
if /I "%~1"=="--allow-lan" set "WORKSHOP_ACTION=AllowLan"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0host-workshop.ps1" -Action "%WORKSHOP_ACTION%" -View "%WORKSHOP_VIEW%"
set "WORKSHOP_RESULT=%ERRORLEVEL%"
if not "%WORKSHOP_RESULT%"=="0" pause
exit /b %WORKSHOP_RESULT%
