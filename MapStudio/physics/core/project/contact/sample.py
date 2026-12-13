"""Collect actor bones and local static mesh bounds in an isolated player."""
from pathlib import Path
import argparse, hashlib, json, os, shutil, sys, tempfile, zipfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "player"))
from run import compile_player, command, OUT, sha, write

parser = argparse.ArgumentParser()
parser.add_argument("--measure-asset", help="Insert an unscaled catalog prop in a second, temporary package")
parser.add_argument("files", type=Path, nargs="+")
args = parser.parse_args()
home = OUT.parent / "contact"
home.mkdir(parents=True, exist_ok=True)
work = Path(tempfile.mkdtemp(prefix="sample-",dir=home))
print(work,flush=True)
os.environ.update(TEMP=str(work),TMP=str(work),MAP_DIST=str(work),DIRECTOR_CPU_READBACK=str(work),
                  CUDA_VISIBLE_DEVICES="-1",DOTNET_CLI_HOME=str(work),DOTNET_PROCESSOR_COUNT="1",
                  DOTNET_CLI_TELEMETRY_OPTOUT="1",PYTHONDONTWRITEBYTECODE="1")
jobs=[]
hashes={}
def calibration(path, dest, asset):
    with zipfile.ZipFile(path) as z:
        parts={k:z.read(k) for k in z.namelist() if k!="package.sha256"}
    d=json.loads(parts["project.director"])
    assert all(p["id"]!="measure" for p in d["props"])
    d["props"].append(dict(id="measure",asset=asset,name="样件",position=dict(x=3,y=.5,z=0),
        scale=dict(x=1,y=1,z=1),rotation=dict(x=0,y=0,z=0)))
    parts["project.director"]=json.dumps(d,ensure_ascii=False,separators=(",",":")).encode()
    parts["package.sha256"]="".join(hashlib.sha256(v).hexdigest()+"  "+k+"\n" for k,v in parts.items()).encode()
    with zipfile.ZipFile(dest,"x",zipfile.ZIP_DEFLATED) as z:
        for k,v in parts.items():z.writestr(k,v)

for i,src in enumerate(args.files):
    src=src.resolve(strict=True)
    hashes[src]=sha(src)
    p=shutil.copyfile(src,work/(str(i)+".directorpack"))
    jobs.append(dict(label=str(i),file=str(p),skeleton=True,prop="*"))
    if not i and args.measure_asset:
        path=work/"measure.directorpack"
        calibration(p,path,args.measure_asset)
        jobs.append(dict(label="measure",file=str(path),skeleton=True,prop="*"))
write(work/"input.json",dict(jobs=jobs))
player=compile_player(work)
log=work/"player.log"
command([player/"DirectorStudio.exe","-batchmode","-nographics","-disable-gpu-skinning","-noaudio",
         "-job-worker-count","1","-logFile",log],player,work/"stdout.log",720)
logs=log.read_text("utf8",errors="replace")
assert "NullGfxDevice" in logs and "READBACK_COMPLETE" in logs
assert all(sha(path)==h for path,h in hashes.items())
report={}
for job in jobs:
    label=job["label"]
    data=json.loads((work/(label+".unity.json")).read_text("utf8"))
    report[label]=dict(sha=sha(Path(job["file"])),fps=data["fps"],frames=data["duration"],
                       joints=[len(a["joint"]) for a in data["actors"]],props=[(p["id"],p["min"],p["max"]) for p in data["props"]])
    print(label,report[label]["joints"],report[label]["props"])
write(work/"report.json",report)
