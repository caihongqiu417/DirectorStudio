"""Build the Player. Author contact beats, then reopen the saved cast in a different process."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--unity", type=Path, required=True)
parser.add_argument("--host", type=Path)
parser.add_argument("--out", type=Path)
args = parser.parse_args()
here = Path(__file__).resolve().parent
root = here.parents[1]
host = args.host.resolve() if args.host else Path(tempfile.mkdtemp(prefix="cast-touch-"))
assets = host / "Assets"
assets.mkdir(parents=True, exist_ok=True)
shutil.copy2(here / "TouchProbe.cs.txt", assets / "TouchProbe.cs")
player = host / "Out/Contacts/Director.exe"
subprocess.run([sys.executable, root / "Tools/build_client.py", "--host", host, "--unity", args.unity,
                "--out", player], check=True)
proof = args.out.resolve() if args.out else host / "Out/receipts"
proof.mkdir(parents=True, exist_ok=True)
for mode in ("author", "reopen"):
    proc = subprocess.run([player, "-batchmode", "-force-d3d11", "-touch-beat-pass", mode, proof,
                           "-logFile", host / "Out" / (mode + ".log"), "-director-workspace",
                           host / "Out" / ("workspace-"+mode)], timeout=150)
    data = json.loads((proof / (mode + ".json")).read_text(encoding="utf8"))
    assert proc.returncode == 0 and not data.get("error"), data.get("error")
author = json.loads((proof / "author.json").read_text(encoding="utf8"))
reopen = json.loads((proof / "reopen.json").read_text(encoding="utf8"))
assert author == reopen, (author, reopen)
print(proof)
