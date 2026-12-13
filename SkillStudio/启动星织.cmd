@echo off
setlocal
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.16 or later is required for the source edition.
  pause
  popd
  exit /b 1
)
if not exist "node_modules\.bin\esbuild.cmd" (
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto fail
)
node tools/build.mjs
if errorlevel 1 goto fail
node server/start.mjs --open
if errorlevel 1 goto fail
popd
exit /b 0
:fail
pause
popd
exit /b 1
