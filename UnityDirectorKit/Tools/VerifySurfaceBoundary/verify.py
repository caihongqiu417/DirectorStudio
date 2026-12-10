"""Build an isolated Windows client and record the two edited works with each ground shader."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

here = Path(__file__).resolve().parent
root = here.parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", required=True, type=Path)
    parser.add_argument("--film", required=True, type=Path, help="The 13 second, 24 fps island work")
    parser.add_argument("--host", type=Path, help="A disposable Unity host; default is a new temporary folder")
    args = parser.parse_args()
    host = args.host.resolve() if args.host else Path(tempfile.mkdtemp(prefix="director-edge-"))
    assets = host / "Assets"
    resources = assets / "Resources"
    resources.mkdir(parents=True, exist_ok=True)
    shutil.copy2(here / "SurfaceBoundaryProbe.cs.txt", assets / "SurfaceBoundaryProbe.cs")
    shutil.copy2(here / "SurfaceBoundaryBefore.shader.txt", resources / "SurfaceBoundaryBefore.shader")
    player = host / "Out/Player/Director.exe"
    subprocess.run([sys.executable, root / "Tools/build_client.py", "--unity", args.editor.resolve(),
                    "--host", host, "--out", player], cwd=root, check=True)
    evidence = Path(tempfile.mkdtemp(prefix="evidence-", dir=host / "Out"))
    subprocess.run([player, "-force-d3d11", "-screen-fullscreen", "0", "-screen-width", "960",
                    "-screen-height", "640", "-director-workspace", evidence / "Works", "-audit-boundary", evidence,
                    "-boundary-film", args.film.resolve(), "-logFile", evidence / "Player.log"], check=True)
    print(evidence)


if __name__ == "__main__":
    main()
