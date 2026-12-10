"""Build a clean UPM host, then compare a directed shot across two Win64 processes."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--editor", type=Path, required=True)
    parser.add_argument("--host", type=Path, required=True)
    args = parser.parse_args()
    host = args.host.resolve()
    for directory in ("Assets/Editor", "Packages", "ProjectSettings", "Out/Player"):
        (host / directory).mkdir(parents=True, exist_ok=True)
    evidence = Path(tempfile.mkdtemp(prefix="shots-", dir=host / "Out"))
    # Editor and Player compilation must see identical serialized fields.
    package = host / "BuildInput/com.cinematic.director"
    shutil.copytree(ROOT / "Packages/com.cinematic.director", package, dirs_exist_ok=True)
    (host / "Packages/manifest.json").write_text(json.dumps({"dependencies": {
        "com.cinematic.director": "file:" + package.as_posix()}}), encoding="utf8")
    shutil.copy2(HERE / "ShotProbe.cs.txt", host / "Assets/ShotProbe.cs")
    build = (ROOT / "Tools/MapTopology/BuildMap.cs.txt").read_text(encoding="utf8")
    build = build.replace("BuildMap", "BuildShot").replace("MapProbe", "ShotProbe")
    build = build.replace("Out/Canyon.exe", "Out/Player/Shot.exe")
    (host / "Assets/Editor/BuildShot.cs").write_text(build, encoding="utf8")
    (host / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n")
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", r"C:\ProgramData"))
    subprocess.run([str(args.editor), "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                    "-projectPath", str(host), "-executeMethod", "BuildShot.Build", "-logFile",
                    str(host / "Out/build.log")], check=True, cwd=host, env=env, timeout=900)
    receipts = []
    for mode in ("author", "reopen"):
        subprocess.run([str(host / "Out/Player/Shot.exe"), "-batchmode", "-force-d3d11",
                        "-trial-pass", mode, "-director-workspace", str(evidence), "-evidence", str(evidence),
                        "-logFile", str(evidence / (mode + ".log"))], cwd=host, env=env, check=True, timeout=180)
        receipts.append(json.loads((evidence / (mode + ".json")).read_text(encoding="utf8")))
    assert receipts[0]["path"] == receipts[1]["path"]
    print(evidence)


if __name__ == "__main__":
    main()
