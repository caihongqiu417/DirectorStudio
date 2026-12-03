@echo off
setlocal
for /f "usebackq delims=" %%d in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%d"
if not defined VSINSTALL exit /b 1
call "%VSINSTALL%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 >nul
pushd "%~dp0"
if not exist "..\..\Build\Native" mkdir "..\..\Build\Native"
cl /utf-8 /nologo /O2 /EHsc /MT /std:c++17 /LD PropGlb.cpp /Fo"..\..\Build\Native\PropGlb.obj" /link /OUT:"..\..\Assets\Plugins\x86_64\DirectorGlb.dll" /IMPLIB:"..\..\Build\Native\DirectorGlb.lib"
set "BUILD_RESULT=%ERRORLEVEL%"
popd
exit /b %BUILD_RESULT%