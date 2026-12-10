"""Capture three director-controlled variants in a Win64 host prepared by VerifyTerrainGaits/verify.py."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[2]
sys.path.insert(0, str(KIT / "Tools/VerifyUPM"))
from verify import private_player


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--host", required=True, type=Path)
    cli.add_argument("--editor", required=True, type=Path)
    cli.add_argument("--skip-build", action="store_true")
    cli.add_argument("--frames", action="store_true", help="Capture the work camera and a second camera at the feet")
    args = cli.parse_args()
    host = args.host.resolve()
    if not (host / "Assets/TerrainGaitProbe.cs").exists():
        cli.error("Prepare this dedicated Unity host with ../verify.py first.")

    out = host / "Out/Footing"
    exe = out / "Player/Director.exe"
    exe.parent.mkdir(parents=True, exist_ok=True)
    old = KIT / "Examples/Verification/TerrainGait/高地步态排演.director.json"
    work = json.loads(old.read_text(encoding="utf-8"))
    work["title"] = "坡道落脚排演"
    (out / "work.director.json").write_text(json.dumps(work, ensure_ascii=False), encoding="utf-8")

    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", ""))
    env.pop("SOLE_EXPERIMENT_022", None)
    env.pop("DIRECTOR_TERRAIN_GAIT_TRIAL", None)
    env.update(DIRECTOR_CLIENT_OUTPUT=str(exe), DIRECTOR_FOOT_ADAPT=str(out),
               DIRECTOR_FOOT_FRAMES="1" if args.frames else "0")
    if not args.skip_build:
        shutil.copyfile(HERE / "FootAdaptProbe.cs.txt", host / "Assets/FootAdaptProbe.cs")
        subprocess.run([args.editor.resolve(), "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                        "-projectPath", host, "-executeMethod", "CinematicDirector.EditorTools.DirectorBuild.BuildWindows",
                        "-logFile", out / "build.log"], env=env, check=True, timeout=1800)
    private_player(exe, out, env)
    receipt = json.loads((out / "result.json").read_text(encoding="utf-8"))
    if receipt.get("error"):
        raise RuntimeError(receipt["error"])
    saved = (out / "work.director.json").read_bytes()
    title = json.loads(saved)["title"]
    (out / (title + ".director.json")).write_bytes(saved.rstrip(b"\r\n") + b"\n")
    subprocess.run([sys.executable, HERE / "assess.py", out], check=True)
    if args.frames:
        subprocess.run([sys.executable, HERE / "movie.py", out], check=True)
    print(out, flush=True)


if __name__ == "__main__":
    main()
