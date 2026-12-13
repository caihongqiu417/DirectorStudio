"""Cross-check all ten unordered surface pairs per frame and actual rig motion."""
from take import cases, Take, angles, MM, world, R, np
from setup_skin import HERE, OUT, RUN, SOLVE, load, save, REVERSED, REFLECTED, MISSED, GEOMETRY
from readback import closest
from capture import UNITY
from kinematics import length
import os, json, sys, struct, subprocess

DOT=UNITY/"NetCoreRuntime/dotnet.exe"
def build():
    runtime=next((UNITY/"NetCoreRuntime/shared/Microsoft.NETCore.App").glob("6.*"))
    lines=["-nologo","-nostdlib+","-target:exe","-langversion:9","-optimize+","-parallel-","-out:Distance.dll",
           '"'+str(HERE/"Distance.cs")+'"']
    lines+=['-r:"'+str(p)+'"' for p in runtime.glob("*.dll") if not p.name.endswith(".Native.dll")
            and (p.name.startswith("System.") or p.name in ("netstandard.dll","mscorlib.dll"))]
    (OUT/"distance.rsp").write_text("\n".join(lines),"utf8")
    subprocess.run([DOT,UNITY/"DotNetSdkRoslyn/csc.dll","-noconfig","@distance.rsp"],cwd=OUT,check=True)
    save("Distance.runtimeconfig.json",{"runtimeOptions":{"tfm":"net6.0","framework":{"name":"Microsoft.NETCore.App","version":runtime.name}}})


def surfaces(take,job):
    folder=OUT/job
    folder.mkdir(exist_ok=True)
    source=GEOMETRY.get(job,job)
    obj=folder/f"{take.index}-object.bin"
    rows=take.moved if job in MISSED else take.rows
    with obj.open("wb") as f:
        f.write(struct.pack("<i",take.tri.size//3))
        for row in (reversed(rows) if job in REVERSED else rows):
            world(take.tri,row).astype("<f8").tofile(f)
    mesh=OUT/source/f"{take.index}-mesh.bin"
    file=folder/f"{take.index}-pairs.jsonl"
    subprocess.run([DOT,"Distance.dll",mesh,obj,file,"mirror" if job in REFLECTED else job],cwd=OUT,check=True)
    result=[json.loads(s) for s in file.read_text("utf8").splitlines()]
    if job in REVERSED:
        result.reverse()
    return source,result


def maxima(metric):
    return {k:dict(peak=float(v.max()),tick=int(v.argmax())) for k,v in metric.items() if np.all(np.isfinite(v))}


def audit(take,job):
    source,stats=surfaces(take,job)
    rig=take.joints(source)
    raw=take.joints("before")
    metrics=[angles(rig[:,j]) for j in range(4)]
    armSummary=[]
    for j,m in enumerate(metrics):
        a=rig[:,j]
        shift=length(a[:,2,:3]-raw[:,j,2,:3])*MM
        turn=np.degrees((R.from_quat(a[:,2,3:])*R.from_quat(raw[:,j,2,3:]).inv()).magnitude())
        m.update(wristOffsetMm=shift,turnOffset=turn)
        armSummary.append(dict(id=take.order[j],**maxima(m)))
    rows=[]
    for t,(parts,points) in enumerate(take.meshes(source)):
        row=take.moved[t] if job in MISSED else take.rows[t]
        pads=[]
        for j,target in zip(take.active,world(take.grips,row)):
            best=np.inf
            for (_,labels,faces),v in zip(parts[j],points[j]):
                tri=v[faces[(labels[faces]==0).all(axis=1)]]
                if len(tri):
                    best=min(best,float(length(closest(target,tri)-target)))
            pads.append(best*MM)
        contact=stats[t]
        owner=take.owner[t] if job not in MISSED else None
        codes=[dict(hand=take.order[i],**{k:float(y[t]) if np.isfinite(y[t]) else None for k,y in m.items()}) for i,m in enumerate(metrics)]
        entry=dict(tick=t,owner=owner,arms=codes,padsMm=pads,pairs=contact,
                   object=sum(v["count"] for k,v in contact.items() if k.endswith("-4")),
                   hands=sum(v["count"] for k,v in contact.items() if not k.endswith("-4")))
        if owner!=None:
            entry.update(supportGapMm=contact[f"{owner}-4"]["gapMm"],supportPadMm=pads[take.active.index(owner)])
        rows.append(entry)
    summary=dict(name=take.name,order=take.order,active=take.active,
                 handHits=[(r["tick"],r["hands"]) for r in rows if r["hands"]],
                 objectHits=[(r["tick"],r["object"]) for r in rows if r["object"]],
                 supportGapMm=max([r["supportGapMm"] for r in rows if r["owner"]!=None],default=None),
                 supportPadMm=max([r["supportPadMm"] for r in rows if r["owner"]!=None],default=None),
                 arms=armSummary)
    if job=="before":
        summary["archivedDifferences"]=[]
        for i,(fresh,old) in enumerate(zip(rows,take.rows)):
            hand=fresh["pairs"]["-".join(map(str,sorted(take.active)))]["count"]
            obj=sum(h["pairs"] for h in old["corrected"]["handToObject"])
            if fresh["object"]!=obj or hand!=old["handPairs"]:
                summary["archivedDifferences"].append([i,fresh["object"],obj,hand,old["handPairs"]])
    save(job+f"/{take.index}-audit.json",dict(summary=summary,rows=rows))
    print(job,take.name,summary["handHits"],summary["objectHits"],summary["supportGapMm"],summary.get("archivedDifferences",[]),flush=True)
    return summary


if __name__=="__main__":
    os.environ["DOTNET_PROCESSOR_COUNT"]="1"
    build()
    for job in sys.argv[1:]:
        save(job+"/summary.json",[audit(Take(test),job) for test in cases()])
