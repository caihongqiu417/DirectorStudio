"""Independent post-handover receiver trial. Do not alter the pre-handover plan."""
from experiment import build,run,load,write,local,folder,sha,command,pose,doc,UNITY,sys
from metrics import surface,integer,gap,delta,mm
import hashlib
import json


def build_late():
    # A second private binary with the same geometry routine and disjoint
    # allowed interval. The previously measured probe and its inputs stay intact.
    engine=build()
    src=engine/"sources/Probe.cs"
    code=src.read_text("utf8")
    changes={
        "if(job.surfaces||tests.trials.Any(t=>t.actor==id&&t.side==side))":
        "if(id==cue.giver&&side==cue.giverHand||job.surfaces||tests.trials.Any(t=>t.actor==id&&t.side==side))",
        "test.key.start+test.key.Length-1>cue.frame":
        "test.key.start<=cue.frame||test.key.start+test.key.Length-1>=cue.carryEnd||test.actor!=cue.receiver",
        "box.Expand(.012f);":
        """box.Encapsulate(new Bounds(app.Stage.PoseRigForActor(cue.giver).Bone(cue.giverHand+"Hand").position,Vector3.one*.5f));
                           Near(file,skins[cue.giver+cue.giverHand],box,true);
                           box.Expand(.012f);"""
    }
    for before,after in changes.items():
        assert code.count(before)==1
        code=code.replace(before,after)
    src.write_text(code,"utf8")
    command([UNITY/"NetCoreRuntime/dotnet.exe",UNITY/"DotNetSdkRoslyn/csc.dll",
            "-noconfig","@build.rsp"],engine,engine/"compile-post.log")
    write(engine/"post.json",dict(source=sha(src),interval="exchange < key <= final hold"))
    return engine


def trials(original,baseline):
    cue,=original["handoffs"]
    who=cue["receiver"]
    side=cue["receiverHand"]
    if not cue.get("missOnPurpose"):raise ValueError("Only missed handovers can be adjusted")
    names={cue["giver"]+"."+cue["giverHand"],who+"."+side}
    pair,=(p for p in baseline[0]["handPairs"] if set(p.split("|"))==names)
    hits=[f["row"]["tick"] for f in baseline if f["handPairs"][pair] and
          cue["frame"]<f["row"]["tick"]<cue["carryEnd"]]
    if not hits:raise ValueError("No observed hand collision")
    if hits[0]<=cue["frame"]+1 or hits[-1]>=cue["carryEnd"]-1:
        raise ValueError("No free frame for entry or exit. Preserve original")
    tick=max(hits,key=lambda t:baseline[t]["handPairs"][pair])
    item=dict(actor=who,side=side,ticks=[tick],hits=hits)
    cases=[dict(item,tag="control")]
    for bone in ("Hand","Forearm","UpperArm"):
        for angle in (2.,5.,10.):
            for axis in range(3):
                for sign in (-1,1):
                    d=[0.,0.,0.]
                    d[axis]=angle*sign
                    length=max(1,round(.2*original["fps"]))
                    start=max(cue["frame"]+1,hits[0]-length)
                    key=dict(name="收手避让",start=start,fadeIn=hits[0]-start,hold=hits[-1]-hits[0]+1,
                        fadeOut=min(length,cue["carryEnd"]-1-hits[-1]),weight=1,
                        joints=[dict(joint=side+bone,degrees=dict(zip("xyz",d)),delayFrames=0,curve=[])])
                    key["id"]=hashlib.sha256((who+cue["id"]+json.dumps(key)).encode()).hexdigest()[:32]
                    cases.append(dict(item,key=key,tag=f"{bone}-{axis}-{sign*angle:g}"))
    return cases


def assess(case,name):
    plan=load(case/(name+".plan.json"))["trials"]
    samples=iter(load(case/(name+".states.json"))["states"])
    results=[]
    base={}
    with (case/(name+".bin")).open("rb") as stream:
        for trial in plan:
            who=trial["actor"]+"."+trial["side"]
            rows=[]
            for t in trial["ticks"]:
                state=next(samples)
                assert t==integer(stream)==state["row"]["tick"] and state["tag"]==trial["tag"]
                a,b,prop=[surface(stream) for i in range(3)]
                if "key" not in trial:base[t]=state
                ref=base[t]
                movements=delta(ref["row"],state["row"])
                assert movements["prop"]==dict(deg=0,mm=0)
                hands=gap(a,b) if len(b[0]) else dict(pairs=0,gapMm=None)
                target=gap(b,prop) if len(b[0]) else dict(pairs=0,gapMm=None)
                rows.append(dict(tick=t,pairs=hands["pairs"],gapMm=hands["gapMm"],
                                 bodyPairs=target["pairs"],bodyMm=target["gapMm"],
                                 take=state["take"],**movements[who]))
            results.append(dict(trial=trial,rows=rows))
        assert not stream.read(1)
    write(case/(name+".metrics.json"),results)
    for record in results:
        if not sum(x["pairs"]+x["bodyPairs"] for x in record["rows"]):
            v=max(record["rows"],key=lambda r:r["wristDeg"])
            print(record["trial"]["tag"],*(round(v[k],3) for k in ("wristMm","wristDeg","relativeDeg")))


if __name__=="__main__":
    previous=local(sys.argv[1])
    audit=local(sys.argv[2])
    engine=local(sys.argv[3]) if len(sys.argv)>3 else build_late()
    for record in sorted(audit.glob("?.json")):
        result=load(record)
        if not result["after"]["handPairs"]:continue
        label="early"+str(result["index"])
        source=previous/(label+".directorpack")
        assert result["copy"]==sha(source)
        cases=trials(doc(source),result["after"]["frames"])
        out=run(engine,"separate",{label:(source,cases)})
        assess(out,label)
