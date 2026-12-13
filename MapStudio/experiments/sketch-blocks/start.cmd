@echo off
setlocal
set "REVIEW=%USERPROFILE%\Documents\ZaojingReview\SketchBlocks-1213"
set "TEMP=%REVIEW%\tmp"
set "TMP=%TEMP%"
set "MAP_DIST=%REVIEW%\dist"
if not exist "%TEMP%" mkdir "%TEMP%"
node "%~dp0window.mjs" %*
if errorlevel 1 pause
