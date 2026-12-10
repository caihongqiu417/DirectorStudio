"""Run from any directory on Windows with Visual Studio Build Tools and a Windows 10+ SDK."""
from pathlib import Path
import os,subprocess,tempfile
src=Path(__file__).resolve().parent
vswhere=Path(os.environ['ProgramFiles(x86)'])/'Microsoft Visual Studio/Installer/vswhere.exe'
vs=Path(subprocess.check_output([vswhere,'-latest','-products','*','-requires','Microsoft.VisualStudio.Component.VC.Tools.x86.x64','-property','installationPath'],text=True).strip())
vc=vs/'VC/Auxiliary/Build/vcvars64.bat'
target=src.parents[1]/'Packages/com.cinematic.director/Runtime/Plugins/x86_64/DirectorWindowsMovie.dll'
target.parent.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory(prefix='director-codec-',ignore_cleanup_errors=True) as tmp:
    # 只接受当前脚本和 VS 定位器给出的路径，编译器不接收素材名。
    bat=Path(tmp)/'build.cmd'
    bat.write_text('@echo off\ncall "'+str(vc)+'" >nul\nif errorlevel 1 exit /b 1\ncl /nologo /std:c++17 /utf-8 /EHsc /O2 /MT /LD "'+str(src/'DirectorWindowsMovie.cpp')+'" /link /OUT:"'+str(target)+'" /IMPLIB:DirectorMovie.lib /Brepro mfplat.lib mfreadwrite.lib mfuuid.lib windowscodecs.lib ole32.lib\n',encoding='mbcs')
    subprocess.run([os.environ['COMSPEC'],'/d','/c',str(bat)],cwd=tmp,check=True)
print(target)
