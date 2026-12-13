"""Check actual solver prop poses against linearly interpolated leg and shoe surfaces."""
import argparse, json, os, sys, tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from offline import load, local, compact, save_plan, rebuild, np
from audit import compile_cpu
from cloud import Cloud
from sample import BASE, sha, write, command

def validate_steps(data,prop,count):
    frames=data["frames"]
    if len(frames)!=count or any(f["tick"]!=t or f["id"]!=prop for t,f in enumerate(frames)):
        raise ValueError("Wrong frame count, order or object")
    by_tick={}
    for row in data["subframes"]:
        t,k,n=row["tick"],row["step"],row["steps"]
        if not all(isinstance(x,int) for x in (t,k,n)) or not (0<=t<count and 1<=k<=n) or row["id"]!=prop:
            raise ValueError("Invalid substep or object")
        by_tick.setdefault(t,[]).append(row)
    if not by_tick:raise ValueError("No actual solver substeps supplied")
    for t,steps in by_tick.items():
        if any(s["step"]!=i+1 or s["steps"]!=len(steps) for i,s in enumerate(steps)):
            raise ValueError("Steps must be ordered 1..steps, tick "+str(t))
        a,b=frames[t],steps[-1]
        for key in ("position","scale"):
            if not np.allclose(a[key],b[key],rtol=0,atol=2e-6):
                raise ValueError("Frame and last substep disagree on "+key+" at "+str(t))
        x,y=np.array(a["rotation"]),np.array(b["rotation"])
        if min(np.linalg.norm(x-y),np.linalg.norm(x+y))>2e-6:
            raise ValueError("Frame and last substep disagree on rotation at "+str(t))
    events={}
    for hit in data["hits"]:
        for item in hit["contacts"]:
            if item["target"]!=prop or not item["impulse"]>0:continue
            t=hit["tick"]
            if t not in by_tick or not 1<=item["step"]<=len(by_tick[t]):
                raise ValueError("Missing positive impulse sample at "+str(t))
            events.setdefault(t,[]).append(item)
    return by_tick,events

def choose(data,prop,count,padding,all_steps):
    by_tick,events=validate_steps(data,prop,count)
    if all_steps or not events:
        ticks=set(by_tick)
        if not ticks.issuperset(range(1,count)):raise ValueError("Need complete solver trace for all steps")
    else:
        ticks={t+d for t in events for d in range(-padding,padding+1) if 1<=t+d<count}
        ticks.update(events)
        if not ticks.issubset(by_tick):raise ValueError("Missing context steps, reduce --padding or export the entire solver trace")
    # Keep the preceding sample at every window boundary, even without its own substeps.
    schedule=[]
    for t in sorted(ticks):
        if t>0 and t-1 not in ticks:
            schedule.append(dict(**data["frames"][t-1],step=1,steps=1,boundary=True))
        schedule.extend(by_tick[t])
    return schedule,events,sorted(ticks)

def fill_world(path,base,split,model,schedule,prop):
    # Reuse the rigid transform conversion while assigning a dense computation index.
    body=rebuild(model,[dict(s,tick=i) for i,s in enumerate(schedule)],prop,len(schedule))
    with path.open("xb") as stream:
        frame=np.empty(base.shape[1:],dtype="<f4")
        for i,s in enumerate(schedule):
            t=s["tick"]
            if s["step"]==s["steps"] or t==0:
                frame[:split]=base[t,:split]
            else:
                a=base[t-1,:split].astype(float)
                frame[:split]=a+(base[t,:split]-a)*(s["step"]/s["steps"])
            frame[split:]=body[i]
            frame.tofile(stream)

def point(s,fps):
    t,k,n=s["tick"],s["step"],s["steps"]
    return dict(tick=t,step=k,steps=n,timeSec=max(0,t-1+k/n)/fps,
        basis="frame" if k==n else "held-start" if t==0 else "linear",boundary=s.get("boundary",False))

def brief(row):
    return {k:row[k] for k in ("tick","step","steps","basis","gapMm","zone","material","pairs")}

def describe(output,schedule,groups,events,ticks,fps):
    rows=[];lookup={};intervals={}
    for idx,(s,line) in enumerate(zip(schedule,output.read_text("utf8").splitlines(),strict=True)):
        raw=json.loads(line)
        if raw["tick"]!=idx:raise ValueError("Substep order mismatch")
        results=raw["results"]
        nearest=min(range(len(results)),key=lambda k:results[k]["gapMm"])
        current=results[nearest]
        zones={};feet={};pairs=0
        for g,v in zip(groups,results,strict=True):
            zone=g["zone"]
            zones[zone]=min(zones.get(zone,np.inf),v["gapMm"])
            if zone.endswith("Foot"):feet[zone]=zones[zone]
            pairs+=len(v["pairs"])
        row=dict(**point(s,fps),gapMm=current["gapMm"],zone=groups[nearest]["zone"],
            material=groups[nearest]["material"],byZoneMm=zones,footGapMm=min(feet.values()) if feet else None,
            pairs=pairs,near=current["near"],points=current["points"],impulses=s.get("impulses"))
        rows.append(row)
        if not row["boundary"]:intervals.setdefault(s["tick"],[]).append(row)
        lookup[s["tick"],s["step"]]=idx
    def minimum(rs):
        return brief(min(rs,key=lambda r:r["gapMm"])) if rs else None
    def segment(t):
        return [r for r in rows if (r["tick"]==t and not r["boundary"]) or (r["tick"]==t-1 and r["step"]==r["steps"])]
    marks=[]
    for t in sorted(events):
        for contact in sorted(events[t],key=lambda c:c["step"]):
            i=lookup[t,contact["step"]]
            now=rows[i]
            marks.append(dict(tick=t,firstObservedStep=contact["step"],joint=contact["joint"],
                summedImpulse=contact["impulse"],jointGapMm=now["byZoneMm"].get(contact["joint"]),
                at=brief(now),before=brief(rows[i-1]) if i else None,
                intervalMin=minimum(segment(t)),end=brief(intervals[t][-1])))
    windows=[]
    for t in sorted(events):
        if not windows or windows[-1][-1]+1<t:windows.append([])
        windows[-1].append(t)
    sections=[]
    for w in windows:
        values=[r for t in w for r in segment(t)]
        nearestFoot=min((r for r in values if r["footGapMm"] is not None),key=lambda r:r["footGapMm"],default=None)
        sections.append(dict(first=w[0],last=w[-1],minimum=minimum(values),
            minFootMm=nearestFoot["footGapMm"] if nearestFoot else None,
            atFoot=point(nearestFoot,fps) if nearestFoot else None))
    resolved=[]
    if all("impulses" in s for s in schedule if not s.get("boundary",False)):
        for i,r in enumerate(rows):
            values=r.get("impulses") or []
            if not values:continue
            resolved.append(dict(**brief(r),impulses=values,before=brief(rows[i-1]) if i else None,
                limbGapsMm={v["joint"]:r["byZoneMm"].get(v["joint"]) for v in values}))
        total=sum(c["impulse"] for e in events.values() for c in e)
        if abs(sum(c["impulse"] for x in resolved for c in x["impulses"])-total)>1e-7:
            raise ValueError("Impulse increments do not match interval totals")
    else:resolved=None
    return rows,dict(intervals=ticks,checked=len(rows),minimum=minimum(rows),resolved=resolved,
        onFrames=minimum([r for r in rows if r["basis"]=="frame"]),
        interpolated=minimum([r for r in rows if r["basis"]=="linear"]),
        intersections=[brief(r) for r in rows if r["pairs"]],impulseWindows=sections,observations=marks)

def run(sample,folder,patterns,padding,all_steps):
    if padding<0:raise ValueError("Padding must be nonnegative")
    inputs=sorted({p for pat in patterns for p in folder.glob(pat) if p.is_file() and p.name.split("-")[0].isdigit()})
    if not inputs:raise ValueError("No matching input tracks")
    run=load(sample/"run.json")
    if not run["rewindExact"]:raise ValueError("Incomplete Player cache")
    parent=BASE/"sub"
    parent.mkdir(parents=True,exist_ok=True)
    work=Path(tempfile.mkdtemp(prefix="check-",dir=parent))
    print(work,flush=True)
    dll=compile_cpu(work)
    out=dict(sample=sample.name,trials=folder.name,padding=padding,allSteps=all_steps,cases={})
    for key in sorted({p.name.split("-")[0] for p in inputs}):
        label="walk-"+key
        c=Cloud(sample/label)
        if sha(c.stem.with_suffix(".directorpack"))!=run["sources"][label]["sha256"]:raise ValueError("Source mismatch")
        arrays,groups,ids,split=compact(c)
        base=np.ascontiguousarray(c.world[:,ids,:])
        model=local(c,base[:,split:])
        write(work/(label+".labels.json"),dict(groups=groups,source=run["sources"][label]))
        for path in inputs:
            if not path.name.startswith(key+"-"):continue
            data=load(path)
            schedule,events,ticks=choose(data,c.data["prop"],len(base),padding,all_steps)
            prefix=path.stem
            raw=work/(prefix+".jsonl")
            with tempfile.TemporaryDirectory(dir=work) as tmp:
                plan=Path(tmp)/"sub.idx"
                vertices=Path(tmp)/"sub.world"
                save_plan(plan,len(ids),len(schedule),arrays)
                fill_world(vertices,base,split,model,schedule,c.data["prop"])
                command(["dotnet",dll,plan,vertices,raw],work,work/(prefix+".log"),600)
            rows,summary=describe(raw,schedule,groups,events,ticks,c.fps)
            write(work/(prefix+".steps.json"),rows)
            out["cases"][prefix]=dict(inputSHA256=sha(path),fps=c.fps,label=label,**summary)
            print(prefix,len(rows),"min",summary["minimum"],"hits",len(summary["intersections"]),
                  "windows",[(v['first'],v['last'],round(v['minimum']['gapMm'],4)) for v in summary["impulseWindows"]],flush=True)
    write(work/"summary.json",out)
    return work

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("sample",type=Path)
    cli.add_argument("trials",type=Path)
    cli.add_argument("--glob",action="append")
    cli.add_argument("--padding",type=int,default=1)
    cli.add_argument("--all",action="store_true")
    args=cli.parse_args()
    run(BASE/args.sample,args.trials,args.glob or ["*-*.json"],args.padding,args.all)
