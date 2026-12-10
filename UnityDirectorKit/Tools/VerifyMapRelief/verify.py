"""Build a Unity Player in a dedicated test host, then measure two GUI-authored works."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[2]
REVIEW = ROOT / "Examples/Verification/MapRelief"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", required=True, type=Path)
    parser.add_argument("--host", required=True, type=Path, help="Dedicated temporary Unity test project")
    args = parser.parse_args()
    host = args.host.resolve()
    assets = host / "Assets"
    assets.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(Path(__file__).with_name("ReliefAudit.cs.txt"), assets / "ReliefAudit.cs")
    out = host / "Output"
    player = out / "Win64/Director.exe"
    subprocess.run([sys.executable, ROOT / "Tools/build_client.py", "--unity", args.editor,
                    "--host", host, "--out", player], check=True)

    works = out / "Works"
    works.mkdir(exist_ok=True)
    cases = [("StoneRise", "Examples/Verification/GaitAuthoring/TerrainWalk.director.json"),
             ("PondCut", "Examples/MeasuredWalk.director.json")]
    with ZipFile(REVIEW / "ReliefWorks.zip") as package:
        for name, initial in cases:
            edited = works / (name + ".director.json")
            edited.write_bytes(package.read(edited.name))
            receipt = out / (name + ".json")
            subprocess.run([player, "-batchmode", "-force-d3d11", "-relief-check", ROOT / initial,
                            edited, receipt, "-logFile", out / (name + ".log")], check=True)
            report = json.loads(receipt.read_text(encoding="utf8"))
            print(name, report["samples"], "ground points;", report["maxOutsideActorGroundDelta"],
                  "m max change outside the contour")


if __name__ == "__main__":
    main()
