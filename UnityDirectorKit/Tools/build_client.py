"""Build a standalone Player using a clean Unity host and the local UPM package."""
import argparse
import json
import os
import shutil
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--unity", required=True, type=Path)
parser.add_argument("--host", required=True, type=Path)
parser.add_argument("--out", type=Path, default=root/"Builds/Windows/Director.exe")
args = parser.parse_args()
host = args.host.resolve()
for relative in ["Assets", "Packages", "ProjectSettings"]:
    (host/relative).mkdir(parents=True, exist_ok=True)
manifest = host/"Packages/manifest.json"
package = (root/"Packages/com.cinematic.director").resolve()
snapshot = host/"BuildInput/com.cinematic.director"
snapshot.parent.mkdir(exist_ok=True)
# Unity separately compiles the Editor and the Player. Both must see the same input.
fresh = snapshot.with_name("next")
if fresh.exists():
    shutil.rmtree(fresh)
shutil.copytree(package, fresh)
if snapshot.exists():
    shutil.rmtree(snapshot)
fresh.rename(snapshot)
version_file = host/"ProjectSettings/ProjectVersion.txt"
if not version_file.exists():
    version_file.write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf-8")
if manifest.exists():
    data = json.loads(manifest.read_text(encoding="utf-8-sig"))
else:
    data = {"dependencies": {}}
data["dependencies"]["com.cinematic.director"] = "file:" + snapshot.as_posix()
manifest.write_text(json.dumps(data, indent=2), encoding="utf-8")
env = os.environ.copy()
env.setdefault("ALLUSERSPROFILE",env.get("PROGRAMDATA",r"C:\ProgramData"))
env["DIRECTOR_CLIENT_OUTPUT"] = str(args.out.resolve())
log = host/"build.log"
result = subprocess.run([str(args.unity),"-batchmode","-nographics","-quit","-buildTarget","Win64",
    "-projectPath",str(host),"-executeMethod","CinematicDirector.EditorTools.DirectorBuild.BuildWindows","-logFile",str(log)],env=env)
print("Build log:",log, flush=True)
if result.returncode:
    lines=log.read_text(encoding="utf-8",errors="replace").splitlines()
    print("\n".join(line for line in lines if "error" in line.lower())[-5000:])
raise SystemExit(result.returncode)

