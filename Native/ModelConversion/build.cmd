@echo off
setlocal
if "%ASSIMP_HEADERS%"=="" exit /b 2
rem Run from an x64 Visual Studio developer prompt. ASSIMP_HEADERS is the official v6.0.6 include folder with its generated config.h.
cl /nologo /EHsc /std:c++17 /utf-8 /MT /O2 /I "%ASSIMP_HEADERS%" "%~dp0DirectorModel.cpp" /Fo:"%TEMP%\DirectorModel.obj" /Fe:"%~dp0..\..\Assets\StreamingAssets\ModelConversion\DirectorModel.exe"
exit /b %ERRORLEVEL%
