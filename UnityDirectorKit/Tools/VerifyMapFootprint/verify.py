"""Run the same Win64 probe against the original package and the current candidate."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess


HERE = Path(__file__).resolve().parent
CURRENT = HERE.parents[1] / "Packages/com.cinematic.director"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(editor, host, package):
    assets = host / "Assets"
    for sub in ("Assets", "Packages", "ProjectSettings", "Out"):
        (host / sub).mkdir(parents=True, exist_ok=True)
    shutil.copy2(HERE / "FootprintProbe.cs.txt", assets / "FootprintProbe.cs")
    # Both editor import and Player build resolve this exact UPM folder.
    (host / "Packages/manifest.json").write_text(json.dumps({
        "dependencies": {"com.cinematic.director": "file:" + package.resolve().as_posix()}
    }), encoding="utf-8")
    (host / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf-8")
    exe = host / "Out/FootprintPlayer/Director.exe"
    env = dict(os.environ)
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", r"C:\ProgramData"))
    env["DIRECTOR_CLIENT_OUTPUT"] = str(exe)
    version = json.loads((package / "package.json").read_text(encoding="utf-8-sig"))["version"]
    log = host / "Out" / ("build-" + version + ".log")
    subprocess.run([editor, "-batchmode", "-nographics", "-quit", "-buildTarget", "Win64",
                    "-projectPath", host, "-executeMethod", "CinematicDirector.EditorTools.DirectorBuild.BuildWindows",
                    "-logFile", log], env=env, check=True, timeout=1200)
    return exe


def run(exe, evidence, mode):
    subprocess.run([exe, "-batchmode", "-force-d3d11", "-director-workspace", evidence / "Works",
                    "-footprint", mode, evidence, "-logFile", evidence / (mode + ".log")],
                   check=True, timeout=240)
    receipt = json.loads((evidence / (mode + ".json")).read_text(encoding="utf-8"))
    assert not receipt.get("error"), receipt.get("error")
    print(mode, len(receipt["checks"]), "checks", flush=True)
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor", required=True, type=Path)
    parser.add_argument("--host", required=True, type=Path)
    parser.add_argument("--legacy-package", type=Path, help="Original v0.2.0 UPM source folder")
    parser.add_argument("--package", type=Path, default=CURRENT)
    parser.add_argument("--phase", choices=("all", "legacy", "candidate"), default="all")
    args = parser.parse_args()
    host = args.host.resolve()
    evidence = host / "Out/Evidence"
    evidence.mkdir(parents=True, exist_ok=True)
    if args.phase in ("all", "legacy"):
        if not args.legacy_package:
            parser.error("--legacy-package is required to author the old works")
        version = json.loads((args.legacy_package / "package.json").read_text(encoding="utf-8-sig"))["version"]
        if version != "0.2.0":
            parser.error("author the baseline with original UPM 0.2.0")
        run(build(args.editor.resolve(), host, args.legacy_package), evidence, "legacy")
    if args.phase in ("all", "candidate"):
        baseline = json.loads((evidence / "legacy.json").read_text(encoding="utf-8"))
        old = {p: sha(p) for p in evidence.glob("legacy-*.director.json")}
        assert len(old) == 2
        exe = build(args.editor.resolve(), host, args.package)
        compare = run(exe, evidence, "compare")
        assert baseline["grids"] == compare["grids"], "old projects changed surface classification"
        assert baseline["pondMeters"] == compare["pondMeters"], "old pond geometry changed"
        assert all(sha(p) == value for p, value in old.items()), "opening changed an original work on disk"
        author = run(exe, evidence, "author")
        reopen = run(exe, evidence, "reopen")
        assert author["grids"][-1] == reopen["grids"][-1]
        assert all(report["actorSupportSamples"] == 146 for report in (author,reopen))
    print(evidence, flush=True)


if __name__ == "__main__":
    main()
