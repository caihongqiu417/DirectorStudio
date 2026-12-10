"""Measure director gait edits in a separate Unity player and reopen its saved work."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--editor", type=Path, required=True)
parser.add_argument("--out", type=Path, required=True)
args = parser.parse_args()
out = args.out.resolve()
host = out / "Host"
assets = host / "Assets"
assets.mkdir(parents=True, exist_ok=True)
shutil.copyfile(HERE / "GaitAuthoringProbe.cs.txt", assets / "GaitAuthoringProbe.cs")
player = out / "Win64/Director.exe"
subprocess.run([sys.executable, HERE.parent / "build_client.py", "--unity", args.editor,
                "--host", host, "--out", player], check=True)
run = Path(tempfile.mkdtemp(prefix="gait-test-", dir=out))
subprocess.run([player, "-batchmode", "-force-d3d11", "-director-workspace", run / "Works",
                "-verify-gait-authoring", run, "-logFile", run / "Player.log"], check=True, timeout=180)
receipt = json.loads((run / "gait-authoring.json").read_bytes())
if receipt.get("failure") or len(receipt["actors"]) != 2:
    raise RuntimeError(receipt.get("failure") or "Expected two measured rigs")
print(run / "gait-authoring.json")
