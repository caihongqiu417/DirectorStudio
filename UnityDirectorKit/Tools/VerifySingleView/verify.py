"""Compile a separate Win64 host and project two known meshes with real Unity cameras."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("--editor",required=True,type=Path)
parser.add_argument("--host",required=True,type=Path,help="Dedicated temporary Unity host")
args=parser.parse_args()
host=args.host.resolve()
assets=host/"Assets"
assets.mkdir(parents=True,exist_ok=True)
shutil.copyfile(Path(__file__).with_name("SingleViewProbe.cs.txt"),assets/"SingleViewProbe.cs")
out=host/"Output"
out.mkdir(exist_ok=True)
exe=out/"Win64/Director.exe"
subprocess.run([sys.executable,ROOT/"Tools/build_client.py","--unity",args.editor,"--host",host,"--out",exe],check=True)
subprocess.run([exe,"-batchmode","-force-d3d11","-single-view-check",out,"-logFile",out/"Player.log"],check=True)

# Remove the new key exactly as an older work would have serialized it.
legacy=json.loads((out/"shed.director.json").read_text(encoding="utf8"))
for view in legacy["map"]["referenceViews"]:
    view.pop("singleViewBlockId",None)
(out/"older-project.director.json").write_text(json.dumps(legacy,ensure_ascii=False),encoding="utf8")
subprocess.run([exe,"-batchmode","-force-d3d11","-single-view-check",out,"-reopen-only","-logFile",out/"Reopen.log"],check=True)
# JsonUtility stores default values for unmeasured fields. Publish only the measurements each process ran.
for filename,phase,omit in [
    ("single-view.json","author",{"translatedHost","orthographicRejected","offAxisRejected"}),
    ("reopened.json","reopen",{"cameraErrorMeters","cameraAngleErrorDegrees","cornerErrorPixels","boxTopErrorMeters",
        "manualDepthBothSides","roofVertices","stairsVertices","roofChangedPixels","stairsChangedPixels",
        "sameCollider","undoArt","hostMeshOnly","missingAssetRestored","visualBoundsError"})
]:
    path=out/filename
    report=json.loads(path.read_text(encoding="utf8"))
    report["phase"]=phase
    for case in report["cases"]:
        for key in omit:
            case.pop(key,None)
    path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
    print(report)
