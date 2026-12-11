"""Compile the local UPM and measure placement/actor anchors in two Windows Player processes."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", type=Path, required=True)
    parser.add_argument("--work", type=Path, required=True)
    args = parser.parse_args()
    work = args.work.resolve()
    host = work / "Host"
    evidence = work / "Evidence"
    (host / "Assets").mkdir(parents=True, exist_ok=True)
    evidence.mkdir(parents=True, exist_ok=True)
    here = Path(__file__).resolve().parent
    shutil.copyfile(here / "ReferenceAnchorProbe.cs.txt", host / "Assets/ReferenceAnchorProbe.cs")
    exe = work / "Player/Director.exe"
    subprocess.run([sys.executable, str(here.parent / "build_client.py"),
                    "--unity", str(args.editor), "--host", str(host), "--out", str(exe)], check=True)
    for mode in ("author", "reopen"):
        run = subprocess.run([str(exe), "-batchmode", "-force-d3d11", "-director-workspace",
                              str(evidence / "Workspace"), "-reference-anchors", mode,
                              str(evidence), "-logFile", str(evidence / (mode + ".log"))], timeout=240)
        receipt = json.loads((evidence / (mode + ".json")).read_text("utf-8-sig"))
        if run.returncode or receipt.get("error"):
            raise RuntimeError(receipt.get("error") or f"{mode} exit {run.returncode}")
        print(mode, len(receipt["checks"]))


if __name__ == "__main__":
    main()
