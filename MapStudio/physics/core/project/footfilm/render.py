"""Read two full-mesh audits and draw synchronized wide and close CPU views."""
import argparse, json, os, shutil, struct, subprocess, sys, tempfile
from pathlib import Path
os.environ.update(OPENBLAS_NUM_THREADS="1",OMP_NUM_THREADS="1",MKL_NUM_THREADS="1",DOTNET_PROCESSOR_COUNT="1",
                  DOTNET_CLI_TELEMETRY_OPTOUT="1",DOTNET_NOLOGO="1",DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE="1")
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"skinwalk"))
from sample import BASE, env, command, write, sha
from cloud import Cloud, np
HOME=BASE.parent/"footfilm"
def read(p):return json.loads(p.read_text("utf-8-sig"))

def build(work):
    env(work)
    def query(k):return subprocess.check_output(["dotnet","--list-"+k],cwd=work,text=True).splitlines()
    sdk=query("sdks")[-1]
    csc=Path(sdk.split("[")[1].strip("]"))/sdk.split()[0]/"Roslyn/bincore/csc.dll"
    line=next(v for v in query("runtimes") if v.startswith("Microsoft.NETCore.App "+sdk.split(".")[0]+"."))
    runtime=Path(line.split("[")[1].strip("]"))/line.split()[1]
    write(work/"Draw.runtimeconfig.json",dict(runtimeOptions=dict(framework=dict(name="Microsoft.NETCore.App",version=line.split()[1]))))
    rsp=["-nologo","-nostdlib+","-target:exe","-optimize+","-parallel-","-out:Draw.dll"]
    rsp+=['-r:"'+str(p)+'"' for p in sorted(runtime.glob("System*.dll")) if not p.name.endswith(".Native.dll")]
    rsp+=['"'+str(HERE/"Draw.cs")+'"']
    (work/"build.rsp").write_text("\n".join(rsp),"utf8")
    command(["dotnet",csc,"-noconfig","@build.rsp"],work,work/"build.log")

def poses(take,c):
    performer=c.names[0].split("/")[0]
    frames=[next(a["joints"] for a in f["actors"] if a["id"]==performer) for f in take["frames"]]
    names=list(frames[0])
    points=np.array([[r[k] for k in names] for r in frames])*[-1.,1.,1.]
    direct=points[:,[names.index(k.split("/")[-1]) for k in c.names]]
    if np.max(np.abs(direct-c.joints))>2e-6:raise ValueError("Skeleton does not align with the sampled legs")
    edges=[]
    def chain(keys,size,color):
        for a,b in zip(keys,keys[1:]):edges.append((names.index(a),names.index(b),size,color))
    chain(["Pelvis","Spine","Chest","Neck","Head"],.044,0)
    for side,color in [("Left",1),("Right",2)]:
        chain(["Chest"]+[side+k for k in ("Shoulder","UpperArm","Forearm","Hand")],.032,color)
        chain(["Pelvis"]+[side+k for k in ("Thigh","Shin","Foot","Toes")],.039,color)
    for key in names:
        if key.endswith(("Foot","Shin","Hand","UpperArm","Forearm")):chain([key,key],.046,3)
    chain(["Head","Head"],.112,3)
    return performer,points,edges

def metrics(audit,index):
    label="walk-"+str(index)
    s=read(audit/"summary.json")
    clip=s["clips"][label]
    c=Cloud(audit.parent/s["sample"]/label)
    if sha(c.stem.with_suffix(".directorpack"))!=clip["sha256"]:raise ValueError("Wrong take")
    frames=[]
    for line in (audit/(label+".jsonl")).read_text().splitlines():
        h=json.loads(line)
        assert h["tick"]==len(frames)
        pairs=[p for r in h["results"] for p in r["pairs"]]
        gap=min(i["gapMm"] for i in h["results"])
        frames.append(dict(count=len(pairs),gap=gap,marked=sorted({k for pair in pairs for k in pair})))
    assert sum(f['count'] for f in frames)==clip["all"]["pairs"] and len(frames)==len(c.world)
    return c,clip,frames

def setup(c):
    # Cache only triangles that can enter the lower-body view, plus all prop faces.
    low=np.min(c.world[:,:,1],axis=0)<1.2
    chunks=[];offset=0;part=0
    for (actor,material,_,_),tri in zip(c.materials,c.chunks,strict=True):
        ids=offset+np.arange(len(tri))
        offset+=len(tri)
        if actor:
            keep=low[tri].any(1)
            if not keep.any():continue
            tri=tri[keep]
            ids=ids[keep]
            z=c.zones[tri]
            colors=np.where(np.isin(z,[1,3]).any(1),1,np.where(np.isin(z,[2,4]).any(1),2,0))
            text=material.lower()
            if "metal" in text or "buckle" in text:colors[:]=3
            if "sole" in text:colors[:]=4
            if "skin" in text:colors[:]=8
        else:
            colors=np.full(len(tri),5+part%2)
            part+=1
        chunks.append(np.column_stack((tri,ids,colors)))
    table=np.vstack(chunks).astype("<i4")
    used=np.unique(table[:,:3])
    mapping=np.empty(c.world.shape[1],dtype="<i4")
    mapping[used]=np.arange(len(used))
    table[:,:3]=mapping[table[:,:3]]
    return table,used

def draw(work,name,c,record,points,edges,floor,center,wide,ticks):
    table,used=setup(c)
    dest=work/(name+".bin")
    with dest.open("xb") as f:
        f.write(struct.pack("<iii4fii",len(ticks),len(used),len(table),floor,*wide,points.shape[1],len(edges)))
        for edge in edges:f.write(struct.pack("<iifi",*edge))
        table.tofile(f)
        for t in ticks:
            f.write(struct.pack("<6f",*center[t],*[c.data["propPositions"][t][k] for k in "xyz"]))
            points[t].astype("<f4").tofile(f)
            marked=record[t]["marked"]
            f.write(struct.pack("<i",len(marked)))
            np.array(marked,"<i4").tofile(f)
            c.world[t,used].tofile(f)
    command(["dotnet",work/"Draw.dll",dest,work/(name+".rgb")],work,work/(name+".log"),900)
    dest.unlink()
    print(name,len(ticks),len(used),len(table),flush=True)

def views(previous,current,takes,skeleton,still=None):
    HOME.mkdir(exist_ok=True)
    work=Path(tempfile.mkdtemp(prefix="views-",dir=HOME))
    print(work,flush=True)
    build(work)
    info=dict(original=previous.name,approved=current.name,takes=takes.name,skeleton=skeleton.name,renderer=sha(HERE/"Draw.cs"),actors=[])
    for index in (0,1):
        take=read(takes/f"{index}-on.take.json")
        versions=[metrics(folder,index) for folder in (previous,current)]
        a,b=[v[0] for v in versions]
        if not np.array_equal(a.joints,b.joints):raise ValueError("Changes in leg joints")
        if sha(takes/f"{index}-on.directorpack")!=versions[1][1]["sha256"]:raise ValueError("Wrong approved file")
        who,points,edges=poses(take,a)
        raw=read(skeleton/f"{2*index}.unity.json")
        actor,=[r for r in raw["actors"] if r["id"]==who]
        exact=np.array([[p[k] for k in "xyz"] for p in actor["points"]]).reshape(len(points),-1,3)
        source=next(x for x in take["frames"][0]["actors"] if x["id"]==who)
        if list(source["joints"])!=actor["joint"] or not np.array_equal(exact,points):
            raise ValueError("Reopened skeleton differs from the sampled take")
        points=exact
        fps=take["fps"];length=len(points)
        assert a.fps==b.fps==fps and len(a.world)==len(b.world)==length
        ticks=still if still else list(range(length))
        ground=take["native"]["floor"]
        floor=ground["position"][1]+.5*ground["shape"]["size"][1]
        boxes=np.array([[[p[k] for k in "xyz"] for p in c.data["propPositions"]] for c in [a,b]])
        foot=a.joints[:,a.names.index(who+"/LeftFoot")]
        aim=np.vstack((boxes,foot[None]))
        focus=(aim.min(0)+aim.max(0))*.5
        focus[:,1]=floor+.265
        center=np.array([np.mean(focus[max(0,t-2):t+3],axis=0) for t in range(length)])
        bounds=np.vstack([points.reshape(-1,3),boxes.reshape(-1,3)])
        wide=.5*(bounds.max(0)+bounds.min(0));wide[1]=.86
        meta=dict(name=who,fps=fps,length=length,ticks=ticks,floor=floor,wide=wide.tolist(),close=center.tolist(),versions=[])
        for j,(c,clip,frames) in enumerate(versions):
            meta["versions"].append(dict(source=clip["sha256"],frames=[dict(count=k["count"],gap=k["gap"]) for k in frames]))
            draw(work,f"{index}-{j}",c,frames,points,edges,floor,center,wide,ticks)
        info["actors"].append(meta)
        write(work/f"{index}.json",meta)
    write(work/"views.json",info)
    return work

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("original",type=Path)
    cli.add_argument("approved",type=Path)
    cli.add_argument("takes",type=Path)
    cli.add_argument("skeleton",type=Path)
    cli.add_argument("--still",nargs="+",type=int)
    args=cli.parse_args()
    views(BASE/args.original,BASE/args.approved,args.takes.resolve(),args.skeleton.resolve(),args.still)
