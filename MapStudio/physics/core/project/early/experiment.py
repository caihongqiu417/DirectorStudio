"""Recompute native motion taps from observed contact windows in a private Player."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import sys
import tempfile
import shutil
import zipfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"player"))
from run import CORE, UNITY, compile_player, command, sha, write

ROOT=CORE/"project"
EARLY=ROOT/"early"
ORIGINAL=ROOT/"copy-bJRbtJ"
SURFACE=ROOT/"player/surface-926t7nsc"
EARLY.mkdir(parents=True,exist_ok=True)
os.environ.update(TMP=str(EARLY),TEMP=str(EARLY),MAP_DIST=str(EARLY),OPENBLAS_NUM_THREADS="1",
    OMP_NUM_THREADS="1",MKL_NUM_THREADS="1",CUDA_VISIBLE_DEVICES="-1",DOTNET_PROCESSOR_COUNT="1",
    DOTNET_CLI_HOME=str(EARLY),DOTNET_CLI_TELEMETRY_OPTOUT="1",PYTHONDONTWRITEBYTECODE="1")


def folder(tag):
    return Path(tempfile.mkdtemp(prefix=tag+"-",dir=EARLY))


def local(name):
    path=(EARLY/name).resolve(strict=True)
    if path.parent!=EARLY or not path.is_dir():
        raise ValueError("Choose an existing local run name")
    return path


def load(path):
    return json.loads(path.read_text("utf-8-sig"))


def build():
    work=folder("engine")
    print(work,flush=True)
    compile_player(work)
    # Only the new, private copy of the reader is extended.
    src=work/"sources/ReadbackProbe.cs"
    code=src.read_text("utf8")
    route="if(job.skeleton){"
    assert code.count(route)==1
    src.write_text(code.replace(route,'if(job.label.StartsWith("early")){Early(job);continue;}\n'+route),"utf8")
    probe=shutil.copyfile(HERE/"Probe.cs",work/"sources/Probe.cs")
    with (work/"build.rsp").open("a",encoding="utf8") as f:
        f.write('\n"'+str(probe)+'"\n')
    command([UNITY/"NetCoreRuntime/dotnet.exe",UNITY/"DotNetSdkRoslyn/csc.dll",
            "-noconfig","@build.rsp"],work,work/"compile-early.log")
    write(work/"probe.json",dict(source=sha(probe),router=sha(src)))
    return work


def doc(file):
    with zipfile.ZipFile(file) as z:
        return json.loads(z.read("project.director"))


def windows(baseline, document):
    """Only runs observed to intersect may generate a local pre-transfer key."""
    cue,=document["handoffs"]
    for actor,side in ((cue["giver"],cue["giverHand"]),(cue["receiver"],cue["receiverHand"])):
        groups=[]
        for row in baseline:
            t=row["tick"]
            if t>=cue["frame"] or t<cue["carryStart"]:
                continue
            hand=next(h for h in row["hands"] if h["actor"]==actor and h["side"]==side)
            if hand["intersections"]:
                if not groups or groups[-1][-1]+1!=t:
                    groups.append([])
                groups[-1].append(t)
        for hits in groups:
            yield actor,side,hits


def pose(document,actor,side,hits,deltas):
    cue,=document["handoffs"]
    transition=max(2,round(document["fps"]*.2))
    lead=min(transition,hits[0]-cue["carryStart"])
    trail=min(transition,cue["frame"]-hits[-1])
    if trail<1:raise ValueError("No room before exchange")
    key=dict(name="持物避让" if actor==cue["giver"] else "迎手避让",start=hits[0]-lead,
             fadeIn=lead,hold=hits[-1]-hits[0]+1,fadeOut=trail,weight=1,
             joints=[dict(joint=side+bone,degrees=dict(zip("xyz",vector)),delayFrames=0,curve=[])
                     for bone,vector in deltas.items()])
    key["id"]=hashlib.sha256((actor+cue["id"]+json.dumps(key,sort_keys=True)).encode()).hexdigest()[:32]
    return key


def plan(index,baseline,source,degrees=(2.,6.,12.),bones=("Hand",)):
    project=doc(source)
    cases=[]
    for group,(who,side,hits) in enumerate(windows(baseline,project)):
        peak=max(hits,key=lambda t:next(h["intersections"] for h in baseline[t]["hands"]
                    if h["actor"]==who and h["side"]==side))
        row=dict(actor=who,side=side,ticks=[peak],hits=hits,group=group)
        cases.append(dict(**row,tag=f"{group}-original"))
        for bone in bones:
            for degree in degrees:
                for axis in range(3):
                    for sign in (-1,1):
                        d=[0.,0.,0.]
                        d[axis]=degree*sign
                        key=pose(project,who,side,hits,{bone:d})
                        cases.append(dict(**row,key=key,tag=f"{group}-{bone}-{axis}-{degree*sign:g}"))
    return cases


def run(engine,tag,tasks,full=False):
    if sha(HERE/"Probe.cs")!=load(engine/"probe.json")["source"]:
        raise ValueError("Build a fresh private Player for this probe")
    out=folder(tag)
    print(out,flush=True)
    jobs=[]
    before={}
    for label,(file,trials) in tasks.items():
        source=file.resolve(strict=True)
        before[str(source)]=sha(source)
        target=shutil.copyfile(source,out/(label+".directorpack"))
        jobs.append(dict(label=label,file=str(target),surfaces=full))
        write(out/(label+".plan.json"),dict(trials=trials))
    write(out/"input.json",dict(jobs=jobs))
    os.environ["DIRECTOR_CPU_READBACK"]=str(out)
    exe=engine/"player/DirectorStudio.exe"
    log=out/"player.log"
    command([exe,"-batchmode","-nographics","-disable-gpu-skinning","-noaudio","-job-worker-count","1",
             "-logFile",log],exe.parent,out/"stdout.log",720)
    text=log.read_text("utf8",errors="replace")
    assert "NullGfxDevice" in text and "READBACK_COMPLETE" in text
    assert all(sha(Path(k))==v for k,v in before.items())
    write(out/"run.json",dict(engine=engine.name,inputs=before,nullGfx=True,rewindChecked=full))
    return out


def seed(engine,extra=False):
    baseline=load(SURFACE/"geometry.json")
    tasks={}
    for i in range(2):
        source=ORIGINAL/f"{i}.directorpack"
        assert sha(source)==load(ROOT/f"player/joints-2d5j2bk0/{i}.approved.json")["packageSHA256"]
        options=dict(bones=("Forearm",),degrees=(5.,10.,17.)) if extra else {}
        trials=plan(i,baseline[f"{i}-soft"],source,**options)
        tasks["early"+str(i)]=(source,trials)
    run(engine,"seed",tasks)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine")
    parser.add_argument("--forearm",action="store_true")
    args=parser.parse_args()
    seed(local(args.engine) if args.engine else build(),args.forearm)
