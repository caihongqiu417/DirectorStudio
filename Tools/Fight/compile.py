"""不经过 Unity 完整构建，直接把运行时代码编进已有 Player。只改 C# 时用，十几秒一轮。
用法：python compile.py [Player 目录，默认 Build/Windows]"""
import sys, subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
UNITY = Path("D:/ProgramFiles/Unity6.2/Editor/Data")
player = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "Build/Windows"
rsp = max((ROOT / "Library/Bee/artifacts").glob("*P.dag/Assembly-CSharp.rsp"), key=lambda k: k.stat().st_mtime)
lines = [x for x in rsp.read_text("utf-8-sig").splitlines() if not x.startswith(("-out:", "-refout:"))]
lines = [x for x in lines if not x.startswith(('"Assets/Runtime/', '"Assets/Art/'))]
for folder in ("Assets/Art", "Assets/Runtime"):
    for p in sorted((ROOT / folder).rglob("*.cs")): lines.append('"' + p.relative_to(ROOT).as_posix() + '"')
out = player / "DirectorStudio_Data/Managed/Assembly-CSharp.dll"
lines.append('-out:"' + out.as_posix() + '"')
response = ROOT / "Temp/fight-compile.rsp"; response.parent.mkdir(exist_ok=True); response.write_text("\n".join(lines), "utf8")
job = subprocess.run([str(UNITY / "NetCoreRuntime/dotnet.exe"), str(UNITY / "DotNetSdkRoslyn/csc.dll"), "@" + str(response)], cwd=ROOT, capture_output=True)
text = (job.stdout + job.stderr).decode(errors="replace")
errors = [l for l in text.splitlines() if "error" in l]
print("\n".join(errors[:40]) if errors else "编译通过 " + str(out))
sys.exit(1 if job.returncode else 0)
