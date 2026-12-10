"""Build a separate Win64 host, then measure visible trees and actual scene ray hits in saved works."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--editor", type=Path, required=True)
    parser.add_argument("--host", type=Path, required=True)
    parser.add_argument("--project", type=Path, nargs="+", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--skip-build", action="store_true")
    opts = parser.parse_args()
    host = opts.host.resolve()
    out = opts.out.resolve()
    for path in (host/"Assets/Editor", host/"Packages", host/"ProjectSettings", host/"Out", out):
        path.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env.setdefault("ALLUSERSPROFILE", env.get("PROGRAMDATA", r"C:\ProgramData"))
    player = host/"Out/Trees.exe"
    if not opts.skip_build:
        package = host/"BuildInput/com.cinematic.director"
        shutil.copytree(ROOT/"Packages/com.cinematic.director", package, dirs_exist_ok=True)
        (host/"Packages/manifest.json").write_text(json.dumps({"dependencies":{
            "com.cinematic.director":"file:"+package.as_posix()}}), encoding="utf8")
        (host/"ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n")
        shutil.copyfile(HERE/"TreeProbe.cs.txt", host/"Assets/TreeProbe.cs")
        build = (ROOT/"Tools/MapTopology/BuildMap.cs.txt").read_text(encoding="utf8")
        build = build.replace("MapProbe","TreeProbe").replace("BuildMap","BuildTrees").replace("Canyon.exe","Trees.exe")
        (host/"Assets/Editor/BuildTrees.cs").write_text(build, encoding="utf8")
        subprocess.run([opts.editor,"-batchmode","-nographics","-quit","-projectPath",host,
                        "-buildTarget","Win64","-executeMethod","BuildTrees.Build","-logFile",host/"build.log"],
                       cwd=host, env=env, check=True, timeout=600)
    for project in opts.project:
        report = out/(project.name.removesuffix(".director.json")+".json")
        subprocess.run([player,"-batchmode","-force-d3d11","-tree-project",project.resolve(),
                        "-tree-report",report,"-director-workspace",host/"Workspace","-logFile",host/(report.stem+".log")],
                       cwd=host, env=env, check=True, timeout=120)
        sample = json.loads(report.read_text(encoding="utf8"))
        print(f"{report}: {len(sample['trees'])} trees, {sample['authoredTypes']} authored types")


if __name__ == "__main__":
    main()
