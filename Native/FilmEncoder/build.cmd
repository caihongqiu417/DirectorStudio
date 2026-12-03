@echo off
setlocal
for /f "usebackq delims=" %%d in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%d"
if not defined VSINSTALL exit /b 1
call "%VSINSTALL%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 >nul
pushd "%~dp0"
if not exist "..\..\Build\Native" mkdir "..\..\Build\Native"
cl /utf-8 /nologo /O2 /EHsc /MT /std:c++17 /LD FilmEncoder.cpp /Fo"..\..\Build\Native\FilmEncoder.obj" /link /OUT:"..\..\Assets\Plugins\x86_64\DirectorFilm.dll" /IMPLIB:"..\..\Build\Native\DirectorFilm.lib" mfreadwrite.lib mfplat.lib mfuuid.lib ole32.lib
set "BUILD_RESULT=%ERRORLEVEL%"
popd
exit /b %BUILD_RESULT%