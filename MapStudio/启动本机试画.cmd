@echo off
setlocal
cd /d "%~dp0"
if not defined ZAOJING_VIDEO_HOME set "ZAOJING_VIDEO_HOME=%USERPROFILE%\Documents\ZaojingReview\stream"
if not exist "%ZAOJING_VIDEO_HOME%\env\Scripts\python.exe" goto missing
if not exist "%ZAOJING_VIDEO_HOME%\sd-turbo\unet\diffusion_pytorch_model.fp16.safetensors" goto missing
if not exist "%ZAOJING_VIDEO_HOME%\taesd\config.json" goto missing
set "ZAOJING_PORT=47962"
node tools\open.mjs
if errorlevel 1 pause
exit /b
:missing
echo Local preview models or Python are missing. See README.md.
pause
exit /b 1
