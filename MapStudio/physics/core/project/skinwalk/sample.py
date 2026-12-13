"""Read final meshes of one moving object and all performers in a private Player."""
import argparse, json, os, shutil, sys, tempfile, time, zipfile
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"player"))
from run import ROOT, OUT, STOCK, UNITY, command, compile_player, write, sha

BASE=OUT.parent/"skinwalk"
def env(path):
    os.environ.update(TEMP=str(path),TMP=str(path),DIRECTOR_CPU_READBACK=str(path),
        MAP_DIST=str(path),CUDA_VISIBLE_DEVICES="-1",DOTNET_PROCESSOR_COUNT="1",DOTNET_CLI_HOME=str(path),
        DOTNET_CLI_TELEMETRY_OPTOUT="1",PYTHONDONTWRITEBYTECODE="1",OPENBLAS_NUM_THREADS="1",OMP_NUM_THREADS="1")

def engine():
    code=HERE/"Probe.cs"
    expected={p.relative_to(ROOT).as_posix():sha(p) for k in ("Runtime","Art") for p in (ROOT/"Assets"/k).rglob("*.cs")}
    for k in ("ReadbackProbe.cs","RelaxProbe.cs","SkeletonProbe.cs"):
        expected["probe/"+k]=sha(HERE.parent/"player"/k)
    expected.update(probe=sha(code),runner=sha(HERE/"sample.py"),base=sha(HERE.parent/"player/run.py"),
        unity=sha(STOCK/"UnityPlayer.dll"),host=sha(STOCK/"DirectorStudio.exe"))
    for marker in BASE.glob("engine-*/signature.json"):
        work=marker.parent
        if json.loads(marker.read_text("utf8"))==expected and (work/"player/DirectorStudio.exe").is_file():
            return work
    work=Path(tempfile.mkdtemp(prefix="engine-",dir=BASE))
    print(work,flush=True)
    env(work)
    compile_player(work)
    router=work/"sources/ReadbackProbe.cs"
    text=router.read_text("utf8")
    key="if(job.skeleton){"
    if text.count(key)!=1:raise RuntimeError("Unsupported Player probe")
    router.write_text(text.replace(key,'if(job.label.StartsWith("walk-")){SkinWalk(job);continue;}\n'+key),"utf8")
    probe=shutil.copyfile(code,work/"sources/Walk.cs")
    with (work/"build.rsp").open("a",encoding="utf8") as f:
        f.write('\n"'+str(probe)+'"\n')
    command([UNITY/"NetCoreRuntime/dotnet.exe",UNITY/"DotNetSdkRoslyn/csc.dll","-noconfig","@build.rsp"],work,work/"compile-walk.log")
    write(work/"signature.json",expected)
    return work

def prop_id(src,prop):
    with zipfile.ZipFile(src) as z:
        doc=json.loads(z.read("project.director"))
    moving=[p["id"] for p in doc["props"] if (p["id"]==prop if prop else p.get("motion"))]
    if len(moving)!=1:raise ValueError("Specify one object with --prop ID")
    return moving[0]

def sample(files,prop=None):
    BASE.mkdir(exist_ok=True,parents=True)
    work=Path(tempfile.mkdtemp(dir=BASE,prefix="sample-"))
    print(work,flush=True)
    sources={}
    jobs=[]
    for n,path in enumerate(files):
        src=path.resolve(strict=True)
        label="walk-"+str(n)
        sources[label]=dict(name=src.name,sha256=sha(src))
        local=shutil.copyfile(src,work/(label+".directorpack"))
        jobs.append(dict(file=str(local),label=label,prop=prop_id(local,prop)))
    write(work/"input.json",dict(jobs=jobs))
    start=time.perf_counter()
    base=engine()
    env(work)
    player=base/"player"
    log=work/"player.log"
    ready=time.perf_counter()
    command([player/"DirectorStudio.exe","-batchmode","-nographics","-disable-gpu-skinning","-noaudio",
         "-job-worker-count","1","-logFile",log],player,work/"stdout.log",1200)
    text=log.read_text("utf8",errors="replace")
    if not ("NullGfxDevice" in text and "READBACK_COMPLETE" in text):raise RuntimeError(log)
    for src,job in zip(files,jobs,strict=True):
        label=job["label"]
        if sha(src)!=sources[label]["sha256"] or sha(Path(job["file"]))!=sha(src):raise RuntimeError("Input changed")
        data=json.loads((work/(label+".json")).read_text("utf-8-sig"))
        print(label,sources[label]["name"],data["fps"],data["duration"],len(data["parts"]),flush=True)
    write(work/"run.json",dict(engine=base.name,assembly=sha(player/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),
        prepareSeconds=ready-start,playerSeconds=time.perf_counter()-ready,sources=sources,nullGfx=True,rewindExact=True))
    return work

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files",nargs="+",type=Path)
    parser.add_argument("--prop")
    args=parser.parse_args()
    sample(args.files,args.prop)
