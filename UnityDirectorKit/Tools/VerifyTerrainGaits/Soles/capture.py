"""Remeasure the shoes in a Windows host created by VerifyTerrainGaits/verify.py."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

from check import EVIDENCE, HERE

sys.path.insert(0, str(HERE.parents[1] / "VerifyUPM"))
from verify import private_player


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", type=Path, required=True)
    parser.add_argument("--editor", type=Path, required=True)
    args = parser.parse_args()
    host = args.host.resolve()
    if not (host / "Assets/TerrainGaitProbe.cs").is_file():
        parser.error("Prepare the dedicated host using ../verify.py first.")

    out = host / "Out/Soles"
    exe = out / "Player/Director.exe"
    exe.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(HERE / "FootDiagnostic.cs.txt", host / "Assets/FootDiagnostic.cs")
    shutil.copyfile(EVIDENCE / "高地步态排演.director.json", out / "work.director.json")
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", ""))
    env.pop("DIRECTOR_TERRAIN_GAIT_TRIAL", None)
    env["DIRECTOR_CLIENT_OUTPUT"] = str(exe)
    env["SOLE_EXPERIMENT_022"] = str(out)
    subprocess.run([args.editor.resolve(), "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                    "-projectPath", host, "-executeMethod", "CinematicDirector.EditorTools.DirectorBuild.BuildWindows",
                    "-logFile", out / "build.log"], env=env, check=True, timeout=1800)
    private_player(exe, out, env)
    subprocess.run([sys.executable, HERE / "check.py", "--observed", out / "samples.json"], check=True)


if __name__ == "__main__":
    main()
