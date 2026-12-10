"""Build a standalone HDRP skinned-character probe in a dedicated Windows Unity project."""
import argparse
import importlib.util
from pathlib import Path
import shutil
import subprocess
import sys


HERE = Path(__file__).resolve().parent
tool = HERE.parent / "VerifyFilmLighting/verify.py"
spec = importlib.util.spec_from_file_location("film_probe", tool)
film_probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(film_probe)


def build(host, editor):
    if not (host / "Assets/FilmVolume.asset").is_file():
        if (host / "Assets").is_dir() and any((host / "Assets").iterdir()):
            raise ValueError("Choose an empty directory or a previously prepared HDRP film probe host.")
        film_probe.build(host, editor)

    source = HERE.parents[1] / "Packages/com.cinematic.director/Runtime/Resources/CinematicGuest"
    with (source / "Einar.fbx").open("rb") as model:
        if not model.read(23).startswith(b"Kaydara FBX Binary"):
            raise ValueError("Einar.fbx is not present as a binary FBX. In the checkout, run git lfs pull.")
    assets = host / "Assets/SkinExperiment"
    assets.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source, assets / "Einar", dirs_exist_ok=True)
    shutil.copy2(HERE / "SkinProbe.cs.txt", assets / "SkinProbe.cs")
    shutil.copy2(HERE / "SkinBuild.cs.txt", host / "Assets/Editor/SkinBuild.cs")
    subprocess.run([editor, "-batchmode", "-quit", "-force-d3d12", "-buildTarget", "Win64",
                    "-projectPath", host, "-executeMethod", "SkinBuild.Run", "-logFile",
                    host / "Out/skin-build.log"], check=True, timeout=5400)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--host", type=Path, required=True)
    cli.add_argument("--editor", type=Path, help="Path to Unity 6000.2.6f2")
    cli.add_argument("--private-desktop", action="store_true", help="Uses pywin32")
    cli.add_argument("--skip-build", action="store_true")
    args = cli.parse_args()
    host = args.host.resolve()
    if not args.skip_build:
        if not args.editor:
            cli.error("Pass --editor when building the Player.")
        build(host, args.editor.resolve())
    player = host / "Out/SkinPlayer/Skin.exe"
    command = list(map(str, [player, "-force-d3d12", "-screen-fullscreen", "0", "-screen-width", "640",
                             "-screen-height", "360", "-logFile", host / "Out/skin-player.log"]))
    if args.private_desktop:
        film_probe.run_in_desktop(command)
    else:
        subprocess.run(command, cwd=player.parent, check=True, timeout=360)
    subprocess.run([sys.executable, HERE / "measure.py", player.parent / "Evidence"], check=True)


if __name__ == "__main__":
    main()
