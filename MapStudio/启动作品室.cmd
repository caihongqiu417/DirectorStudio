@echo off
setlocal
cd /d "%~dp0"
node tools\works.mjs %*
if errorlevel 1 pause
exit /b
