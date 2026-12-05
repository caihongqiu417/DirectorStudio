"""用普通 Windows Player 核对 06 版《近身防守》的旧规则、徒手表面、水平改位和帧间穿越。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile


here = Path(__file__).resolve().parent
repo = here.parents[2]
args = argparse.ArgumentParser(description=__doc__)
args.add_argument("project", type=Path, help="已解包的 06 版《近身防守》工程")
args.add_argument("--player", type=Path, default=repo / "Build/Windows/DirectorStudio.exe")
args.add_argument("--unity", type=Path, default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
args.add_argument("--out", type=Path, default=repo / "Evidence/HandContact")
options = args.parse_args()

source = options.project.resolve()
output = options.out.resolve()
output.mkdir(parents=True, exist_ok=True)
build = runpy.run_path(str(here.parent / "PoseTiming/verify.py"))["private_player"]
with tempfile.TemporaryDirectory(prefix="DirectorHandContact-") as workspace:
    player = build(options.player.resolve(), Path(workspace), options.unity.resolve(), here / "HandContactProbe.cs")
    subprocess.run([str(player), "-batchmode", "-force-d3d11", "-logFile", str(output / "player.log"), str(source)],
                   cwd=player.parent, env=dict(os.environ, HAND_CONTACT_OUT=str(output)), check=True, timeout=600)

log = (output / "player.log").read_text(encoding="utf-8", errors="replace")
if "HAND_CONTACT_DONE" not in log:
    raise SystemExit("未完成全部回归，请查看 player.log")
for row in json.loads((output / "candidate.json").read_text(encoding="utf-8-sig"))["cases"]:
    print(f"{row['name']}  {row['kind']}  F{row['frame']}  {row['ms']:.1f} ms")
