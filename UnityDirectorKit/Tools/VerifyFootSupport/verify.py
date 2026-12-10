"""Measure shoe geometry and GPU silhouettes in an ordinary Windows build."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

p=argparse.ArgumentParser(description=__doc__)
p.add_argument("--unity",required=True,type=Path)
p.add_argument("--project",required=True,type=Path)
p.add_argument("--host",type=Path)
args=p.parse_args()
here=Path(__file__).resolve().parent
root=here.parents[1]
host=args.host.resolve() if args.host else Path(tempfile.mkdtemp(prefix="director-sole-"))
assets=host/"Assets";(assets/"Resources").mkdir(parents=True,exist_ok=True)
for name in ("SoleProbe.cs","SoleFilmProbe.cs"):
    shutil.copy2(here/(name+".txt"),assets/name)
shutil.copy2(here/"SoleSilhouette.shader.txt",assets/"Resources/SoleSilhouette.shader")
player=host/"Out/FootChecks/Director.exe"
subprocess.run([sys.executable,root/"Tools/build_client.py","--unity",args.unity,"--host",host,"--out",player],check=True)
for label,mode,options in [("before","-inspect-soles",["-uncalibrated-soles"]),("after","-inspect-soles",[]),
                           ("film","-sole-film",[])]:
    out=host/"Out"/label;out.mkdir(exist_ok=True)
    subprocess.run([player,"-batchmode","-force-d3d11",mode,args.project.resolve(),out,*options,
                    "-logFile",host/"Out"/(label+".log"),"-director-workspace",host/"Out"/("work-"+label)],
                   check=True,timeout=180)
    if mode=="-inspect-soles":
        report=json.loads((out/"measure.json").read_text())
        assert not report.get("error") and all(row["supported"] for row in report["frames"])
print(host/"Out")
