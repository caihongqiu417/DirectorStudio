"""Calibrate two rendered views, triangulate independent Unity projections and reopen the work."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--editor", type=Path, required=True)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()
out = args.out.resolve()
assets = out / "Host/Assets"
assets.mkdir(parents=True, exist_ok=True)
shutil.copyfile(here / "LandmarkProbe.cs.txt", assets / "LandmarkProbe.cs")
player = out / "Win64/Director.exe"
subprocess.run([sys.executable, here.parent / "build_client.py", "--unity", args.editor,
                "--host", out / "Host", "--out", player], check=True)
run = Path(tempfile.mkdtemp(prefix="landmarks-", dir=out))
subprocess.run([player, "-batchmode", "-force-d3d11", "-director-workspace", run / "Works",
                "-verify-landmarks", run, "-logFile", run / "Player.log"], check=True, timeout=180)
print((run / "measurements.json").read_text(encoding="utf-8"))
print(run)
