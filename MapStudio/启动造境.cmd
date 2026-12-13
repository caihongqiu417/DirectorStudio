@echo off
setlocal
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22.16 or later.
  pause
  popd
  exit /b 1
)
node tools/open.mjs
if errorlevel 1 pause
popd
