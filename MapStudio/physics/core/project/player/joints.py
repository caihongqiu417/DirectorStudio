"""Read final world-space pose joints for both versions of the three shots."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from run import compile_player, command, OUT, ROOT, sha, write

source=Path(sys.argv[1]).resolve(strict=True)
work=Path(tempfile.mkdtemp(prefix="joints-",dir=OUT))
print(work,flush=True)
start=time.monotonic()
os.environ.update(TMP=str(work),TEMP=str(work),MAP_DIST=str(work),DIRECTOR_CPU_READBACK=str(work),
                  CUDA_VISIBLE_DEVICES="-1",DOTNET_CLI_HOME=str(work),DOTNET_PROCESSOR_COUNT="1",
                  DOTNET_CLI_TELEMETRY_OPTOUT="1",PYTHONDONTWRITEBYTECODE="1")
jobs=[]
hashes={}
for i,uri in enumerate(("Verification/PropRecast/罗盘·双人交接","Verification/PropRecast/青釉杯·双人交接",
                         "Guide/练习作品/自选握点·青釉杯")):
    cases=(("original",ROOT/"Tools"/(uri+".directorpack")),("approved",source/f"{i}.directorpack"))
    if "--direct" in sys.argv[2:]:
        cases=() if i==2 else (("direct",source/f"{i}.directorpack"),)
    for name,file in cases:
        label=f"{i}.{name}"
        hashes[str(file)]=sha(file)
        copy=shutil.copyfile(file,work/(label+".directorpack"))
        jobs.append(dict(label=label,file=str(copy),skeleton=True))
write(work/"input.json",dict(jobs=jobs))
write(work/"packages.json",hashes)
player=compile_player(work)
ready=time.monotonic()
log=work/"player.log"
command([player/"DirectorStudio.exe","-batchmode","-nographics","-disable-gpu-skinning",
         "-noaudio","-job-worker-count","1","-logFile",log],player,work/"stdout.log",720)
logs=log.read_text("utf8",errors="replace")
assert "NullGfxDevice" in logs and "READBACK_COMPLETE" in logs
assert all(sha(Path(file))==digest for file,digest in hashes.items())
write(work/"run.json",dict(nullGfx=True,buildSeconds=ready-start,playerSeconds=time.monotonic()-ready,
                           packageHashesUnchanged=True,allJointsRewindExact=True))
for job in jobs:
    name=job["label"]
    data=json.loads((work/(name+".unity.json")).read_text("utf8"))
    result=dict(fps=data["fps"],duration=data["duration"],coordinates="right-handed, Y up, metres",
                packageSHA256=sha(Path(job["file"])),frames=[],bindings={})
    for a in data["actors"]:
        bindings=dict(zip(a["joint"],a["source"],strict=True))
        assert len(a["points"])==len(bindings)*data["duration"]
        result["bindings"][a["id"]]=bindings
        print(name,a["id"],len(bindings),[n for n in bindings if n.endswith("Toes")])
    for t in range(data["duration"]):
        frame=dict(tick=t,actors=[])
        for a in data["actors"]:
            k=len(a["joint"])
            points=a["points"][k*t:k*(t+1)]
            joints={joint:[-p["x"],p["y"],p["z"]] for joint,p in zip(a["joint"],points,strict=True)}
            frame["actors"].append(dict(id=a["id"],joints=joints))
        result["frames"].append(frame)
    with (work/(name+".json")).open("x",encoding="utf8") as fp:
        json.dump(result,fp,ensure_ascii=False,allow_nan=False,separators=(",",":"))
