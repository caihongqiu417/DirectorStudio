"""Build the Windows Player and exercise the four contact chains in a clean host."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--unity", required=True, type=Path)
parser.add_argument("--host", type=Path)
args = parser.parse_args()
here = Path(__file__).resolve().parent
root = here.parents[1]
host = args.host.resolve() if args.host else Path(tempfile.mkdtemp(prefix="cast-contacts-"))
assets = host / "Assets"
assets.mkdir(parents=True, exist_ok=True)
shutil.copy2(here / "CastRigProbe.cs.txt", assets / "CastRigProbe.cs")
player = host / "Out" / "CastContacts" / "Director.exe"
subprocess.run([sys.executable, root / "Tools/build_client.py", "--host", host, "--unity", args.unity,
                "--out", player], check=True)
receipt = host / "Out" / "CastRig.json"
subprocess.run([player, "-batchmode", "-force-d3d11", "-cast-rig-receipt", receipt, "-logFile",
                host / "Out" / "rig-player.log", "-director-workspace", host / "Out" / "workspace"],
               timeout=120, check=True)
report = json.loads(receipt.read_text(encoding="utf-8"))
assert not report.get("error"), report["error"]
assert len(report["actors"]) == 3
print(receipt)
