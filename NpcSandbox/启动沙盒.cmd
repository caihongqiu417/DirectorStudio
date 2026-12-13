@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\mediabunny\dist\bundles\mediabunny.min.mjs (
  call npm.cmd ci --omit=dev
  if errorlevel 1 goto failed
)
node server.mjs --open
if not errorlevel 1 exit /b 0
:failed
pause
