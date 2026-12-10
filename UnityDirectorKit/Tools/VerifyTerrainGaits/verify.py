"""Build the public package in a dedicated Win64 host and exercise actual support colliders and animation clips."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "VerifyUPM"))
from verify import private_player


def run(args):
    host = args.host.resolve()
    output = host / "Out"
    for folder in ("Assets", "Packages", "ProjectSettings", "Out"):
        (host / folder).mkdir(exist_ok=True, parents=True)
    exe = output / "Player/Director.exe"
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", r"C:\ProgramData"))
    if not args.skip_build:
        package = args.package.resolve()
        deps = {"dependencies": {"com.cinematic.director": "file:" + package.as_posix()}}
        (host / "Packages/manifest.json").write_text(json.dumps(deps), encoding="utf-8")
        (host / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n")
        shutil.copyfile(HERE / "TerrainGaitProbe.cs.txt", host / "Assets/TerrainGaitProbe.cs")
        env["DIRECTOR_CLIENT_OUTPUT"] = str(exe)
        subprocess.run([args.editor.resolve(), "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                        "-projectPath", host, "-executeMethod", "CinematicDirector.EditorTools.DirectorBuild.BuildWindows",
                        "-logFile", output / "build.log"], env=env, check=True, timeout=1800)
    evidence = output / ("Diagnostic" if args.synthetic else "Evidence")
    evidence.mkdir(exist_ok=True)
    env["DIRECTOR_TERRAIN_GAIT_TRIAL"] = str(evidence)
    if args.synthetic:
        env["DIRECTOR_TERRAIN_GAIT_DIAGNOSTIC"] = "1"
    private_player(exe, evidence, env)
    receipt = json.loads((evidence / "terrain-gait.json").read_text(encoding="utf-8"))
    assert not receipt.get("error"), receipt
    if not args.synthetic:
        assert receipt["recordedSources"]
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-framerate", "24", "-i",
                        evidence / "frames/%04d.png", "-frames:v", "97", "-c:v", "libx264", "-crf", "16",
                        "-pix_fmt", "yuv420p", "-metadata", "artist=Blender Foundation / Carnegie Mellon University Graphics Lab",
                        "-metadata", "comment=Einar Rig (CC-BY) Blender Foundation | studio.blender.org. "
                        "Retargeted CMU Graphics Lab performances; NSF EIA-0196217. https://mocap.cs.cmu.edu/ . "
                        "Base locomotion from Quaternius Universal Animation Library (CC0).",
                        evidence / "TerrainGait.mp4"], check=True)
    print(evidence, receipt, flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--host", type=Path, required=True)
    cli.add_argument("--editor", type=Path, required=True)
    cli.add_argument("--package", type=Path, default=HERE.parents[1] / "Packages/com.cinematic.director")
    cli.add_argument("--skip-build", action="store_true")
    cli.add_argument("--synthetic", action="store_true", help="Test mixer math only; never marks source data as recorded.")
    run(cli.parse_args())
