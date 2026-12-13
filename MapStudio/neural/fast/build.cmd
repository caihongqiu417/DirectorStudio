@echo off
setlocal
if not defined MAP_DIST exit /b 1
if not exist "%MAP_DIST%" mkdir "%MAP_DIST%" || exit /b 1
pushd "%MAP_DIST%" || exit /b 1
if not defined VSCMD_VER call "%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1
cl /nologo /O2 /fp:precise /arch:AVX2 /LD /EHsc "%~dp0fuse.cpp" "%~dp0shot.cpp" /Fe:preview.dll
if errorlevel 1 exit /b 1
popd
