"""Build a Win64 Player. Photograph two sets, estimate lenses, and reopen each work."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--editor", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--use-built-player", action="store_true")
    parser.add_argument("--photos-only", action="store_true")
    args = parser.parse_args()
    host = args.out.resolve() if args.out else Path(tempfile.mkdtemp(prefix="director-focal-"))
    for name in ("Assets/Editor","Packages","ProjectSettings","BuildInput","Out/Focal","Out/focal-evidence"):
        (host/name).mkdir(parents=True,exist_ok=True)
    env=os.environ.copy()
    if not env.get("ALLUSERSPROFILE"):
        env["ALLUSERSPROFILE"]=env["PROGRAMDATA"]
    if not args.use_built_player:
        if not args.editor:
            parser.error("An editor is required for build.")
        package=host/"BuildInput"/("focal-"+uuid.uuid4().hex[:8])
        shutil.copytree(ROOT/"Packages/com.cinematic.director",package)
        (host/"Packages/manifest.json").write_text(json.dumps({"dependencies":{"com.cinematic.director":"file:"+package.as_posix()}}))
        (host/"ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n")
        shutil.copy2(HERE/"BuildFocal.cs.txt",host/"Assets/Editor/BuildFocal.cs")
        shutil.copy2(HERE/"FocalProbe.cs.txt",host/"Assets/FocalProbe.cs")
        subprocess.run([str(args.editor),"-batchmode","-nographics","-quit","-buildTarget","Win64","-projectPath",str(host),
                        "-executeMethod","BuildFocal.Build","-logFile",str(host/"Out/focal-build.log")],
                       cwd=host,env=env,check=True,timeout=900)
    evidence=host/"Out/focal-evidence"
    for mode in (("photos",) if args.photos_only else ("photos","author","reopen")):
        subprocess.run([str(host/"Out/Focal/Focal.exe"),"-batchmode","-force-d3d11","-trial-pass",mode,
                        "-evidence",str(evidence),"-marks",str(HERE/"Marks.json"),"-logFile",str(host/("Out/focal-"+mode+".log"))],
                       cwd=host,env=env,check=True,timeout=180)
    if not args.photos_only:
        a=json.loads((evidence/"author.json").read_text(encoding="utf8"))
        b=json.loads((evidence/"reopen.json").read_text(encoding="utf8"))
        assert len(a["frames"])==len(b["frames"])==2
        for case,reopened in zip(a["frames"],b["frames"]):
            assert reopened["referenceId"]==case["referenceId"] and reopened["edgeCount"]==4
            assert abs(reopened["cameraFov"]-case["markedFov"])<.015
            assert abs(reopened["boundFov"]-case["markedFov"])<.015
            work=json.loads((evidence/(case["name"]+".director.json")).read_text(encoding="utf8"))
            keys=work["cameraKeys"]
            assert [(k["time"],k["pitch"],k["yaw"],k["distance"],k["focalLength"]) for k in keys] == [
                (0,32,19,12,34), (5,23,41,9,47)]
            assert all(set(k["target"].values())=={0} for k in keys)
            assert work["viewPose"]["pitch"]==32 and work["viewPose"]["yaw"]==19 and not work["followCameraTrack"]
    print(evidence,flush=True)


if __name__=="__main__":
    main()
