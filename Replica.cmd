@echo off
rem Opens Replica in its own terminal window. Double-click this file, or pin a shortcut to it.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install || (pause & exit /b 1)
)
where wt >nul 2>nul
if %errorlevel%==0 (
  start "" wt -w new --title Replica -d "%~dp0." cmd /k "npm start"
) else (
  start "Replica" cmd /k "npm start"
)
