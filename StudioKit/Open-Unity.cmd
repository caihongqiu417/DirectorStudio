@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "version=2022.3.62f3c1"
set "editor=%UNITY_STATION_EDITOR%"
if not "%~1"=="" if /i not "%~1"=="--verify" set "editor=%~f1"
if not defined editor if exist "D:\ProgramFiles\UnityHub\UnityEditor%version%\%version%\Editor\Unity.exe" set "editor=D:\ProgramFiles\UnityHub\UnityEditor%version%\%version%\Editor\Unity.exe"
if not defined editor if exist "%ProgramFiles%\Unity\Hub\Editor\%version%\Editor\Unity.exe" set "editor=%ProgramFiles%\Unity\Hub\Editor\%version%\Editor\Unity.exe"
if not defined editor if exist "%ProgramFiles%\Unity\Editor\Unity.exe" set "editor=%ProgramFiles%\Unity\Editor\Unity.exe"
if not exist "%editor%" goto :missing
for %%I in ("%editor%") do set "editorName=%%~nxI"
if /i not "%editorName%"=="Unity.exe" goto :missing
for %%I in ("%editor%") do set "json=%%~dpIData\Managed\Newtonsoft.Json.dll"
if not exist "%json%" goto :missing
set "source=%~dp0UnityProject"
set "project=%~dp0Station-Offline"
if not exist "%source%\Assets\Station.unity" goto :invalid
if exist "%project%\.station-ready" goto :run
if exist "%project%" goto :invalid
mkdir "%project%" || goto :invalid
for %%F in (Assets Packages ProjectSettings) do (
  robocopy "%source%\%%F" "%project%\%%F" /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP
  if errorlevel 8 goto :invalid
)
if exist "%project%\Assets\Plugins\Newtonsoft.Json.dll" goto :invalid
copy /B "%json%" "%project%\Assets\Plugins\Newtonsoft.Json.dll" >nul || goto :invalid
echo %version% >"%project%\.station-ready"
:run
if not exist "%project%\Assets\Station.unity" goto :invalid
if /i "%~1"=="--verify" goto :verify
if /i "%~2"=="--verify" goto :verify
"%editor%" -noUpm -projectPath "%project%"
exit /b %errorlevel%
:verify
start "" /wait "%editor%" -noUpm -batchmode -nographics -projectPath "%project%" -executeMethod StationPlayback.VerifyPlayback -logFile "%project%\StationPlayback.log"
if errorlevel 1 exit /b 1
findstr /C:"STATION_" "%project%\StationPlayback.log"
findstr /C:"STATION_PASS" "%project%\StationPlayback.log" >nul
exit /b %errorlevel%
:missing
echo Drag the Unity %version% Editor\Unity.exe onto Open-Unity.cmd or set UNITY_STATION_EDITOR.
if /i not "%~1"=="--verify" pause
exit /b 2
:invalid
echo Keep UnityProject beside this file. Use a fresh writable folder for first launch.
echo No existing Station-Offline folder will be overwritten.
if /i not "%~1"=="--verify" pause
exit /b 3
