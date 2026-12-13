"""Replay SDK rigid transforms on cached final skin without starting a Player."""
import argparse, json, os, struct, tempfile, zipfile
from pathlib import Path
os.environ.update(OPENBLAS_NUM_THREADS="1",OMP_NUM_THREADS="1",MKL_NUM_THREADS="1")
from scipy.spatial.transform import Rotation
from sample import BASE, write, sha, command
from cloud import Cloud, ZONE, np
from audit import compile_cpu, summarize

def load(path):
    return json.loads(path.read_text("utf-8-sig"))

def compact(c):
    # Keep global face IDs from the original full readback for direct comparisons.
    props=[];pieces={};start=0
    for info,tri in zip(c.materials,c.chunks,strict=True):
        actor,material,renderer,sub=info
        data=np.column_stack((tri,np.arange(start,start+len(tri),dtype="<i4")))
        start+=len(tri)
        if not actor:
            props.append(data)
            continue
        if not c.zones[tri].any():continue
        a,b,d=c.zones[tri].T
        z=np.where((a==b)|(a==d),a,np.where(b==d,b,np.maximum.reduce((a,b,d))))
        for value in np.unique(z):
            if value:
                pieces.setdefault((actor,material,ZONE[value]),[]).append(data[z==value])
    if not props or not pieces:raise ValueError("Missing prop or limb")
    groups=[dict(actor=a,material=m,zone=z,faces=sum(map(len,v))) for (a,m,z),v in pieces.items()]
    arrays=[np.vstack(props)]+[np.vstack(v) for v in pieces.values()]
    actor_ids=np.unique(np.vstack(arrays[1:])[:,:3])
    prop_ids=np.unique(arrays[0][:,:3])
    ids=np.r_[actor_ids,prop_ids]
    remap=np.empty(c.world.shape[1],dtype="<i4")
    remap[ids]=np.arange(len(ids))
    for tri in arrays:tri[:,:3]=remap[tri[:,:3]]
    return arrays,groups,ids,len(actor_ids)

def save_plan(path,npoints,frames,arrays):
    with path.open("xb") as f:
        f.write(struct.pack("<ii",frames,npoints))
        for k,array in enumerate(arrays):
            if k==1:f.write(struct.pack("<i",len(arrays)-1))
            f.write(struct.pack("<i",len(array)))
            array.astype("<i4",copy=False).tofile(f)

def vector(item,keys="xyz"):
    return np.array([item[k] for k in keys],dtype=float)

def local(c,prop):
    with zipfile.ZipFile(c.stem.with_suffix(".directorpack")) as z:
        document=json.loads(z.read("project.director"))
    p,=[v for v in document["props"] if v["id"]==c.data["prop"]]
    key=next((k for k in p.get("motion",[]) if k["frame"]==0),p)
    s=vector(key["scale"])
    if np.min(np.abs(s))<1e-8:raise ValueError("Singular source scale")
    pos=vector(c.data["propPositions"][0])
    rot=Rotation.from_quat(vector(c.data["propRotations"][0],"xyzw"))
    return rot.inv().apply(prop[0].astype(float)-pos)/s

def rebuild(local_points,frames,prop,n):
    if [r["tick"] for r in frames]!=list(range(n)) or any(r["id"]!=prop for r in frames):
        raise ValueError("Expected one ordered transform per sampled frame for the same object")
    p,q,s=[np.asarray([r[k] for r in frames],dtype=float) for k in ("position","rotation","scale")]
    if p.shape!=(n,3) or q.shape!=(n,4) or s.shape!=(n,3) or not all(np.isfinite(a).all() for a in (p,q,s)):
        raise ValueError("Invalid track dimensions or non-finite values")
    if (np.abs(s)<1e-8).any():raise ValueError("Singular scale")
    # Unity retains Y and Z, mirrors X. Quaternion vector parts are axial.
    p*=np.array([-1.,1.,1.])
    r=Rotation.from_quat(q*np.array([1.,-1.,-1.,1.])).as_matrix()
    return p[:,None]+(local_points[None]*s[:,None])@r.transpose(0,2,1)

def per_frame(values,groups):
    data=[]
    for row in values:
        items=row["results"]
        k=min(range(len(items)),key=lambda i:items[i]["gapMm"])
        n=sum(len(v["pairs"]) for v in items)
        data.append(dict(tick=row["tick"],gapMm=items[k]["gapMm"],pairs=n,group=k,
            byZone={z:min(item["gapMm"] for item,g in zip(items,groups,strict=True) if g['zone']==z)
                for z in sorted({g["zone"] for g in groups})}))
    return data

def compare(source,label,values,groups,deltas):
    labels=load(source/(label+".labels.json"))["groups"]
    keep=[i for i,g in enumerate(labels) if g["zone"]!="Other"]
    if groups!=[labels[k] for k in keep]:raise ValueError("Reference group mismatch")
    worst=0.;different=[];counts=0
    for line,row in zip((source/(label+".jsonl")).read_text("utf8").splitlines(),values,strict=True):
        ref=json.loads(line)
        if ref["tick"]!=row["tick"]:raise ValueError("Tick mismatch")
        for index,now in zip(keep,row["results"],strict=True):
            before=ref["results"][index]
            worst=max(worst,abs(before["gapMm"]-now["gapMm"]))
            changed=set(map(tuple,before["pairs"]))^set(map(tuple,now["pairs"]))
            if changed:different.append([row["tick"],index,len(changed)])
            counts+=1
    return dict(maxVertexMm=float(np.max(deltas)),maxGapDeltaMm=worst,differentPairs=different,checkedGroups=counts)

def trial(sample,source,patterns,baseline,reference):
    sample=sample.resolve(strict=True)
    run=load(sample/"run.json")
    if not run["rewindExact"]:raise ValueError("Incomplete readback")
    inputs=sorted({p for pattern in patterns for p in source.glob(pattern) if p.is_file() and p.name.split("-")[0].isdigit()})
    if not inputs:raise ValueError("No <index>-*.json candidates")
    work=Path(tempfile.mkdtemp(prefix="offline-",dir=BASE))
    print(work,flush=True)
    dll=compile_cpu(work)
    report=dict(sample=sample.name,inputs=source.name,comparisons={},cases={})
    for key in sorted({p.name.split("-")[0] for p in inputs}):
        label="walk-"+key
        c=Cloud(sample/label)
        if sha(c.stem.with_suffix(".directorpack"))!=run["sources"][label]["sha256"]:raise ValueError("Source changed")
        arrays,groups,ids,split=compact(c)
        buf=np.ascontiguousarray(c.world[:,ids,:])
        initial=buf[:,split:].copy()
        model=local(c,initial)
        write(work/(label+".labels.json"),dict(groups=groups,source=run["sources"][label]))
        plan=work/(label+".idx")
        save_plan(plan,len(ids),len(buf),arrays)
        scratch=work/(label+".tmp")
        cases=[(p.stem,p,False) for p in inputs if p.name.startswith(key+"-")]
        if baseline:
            cases.insert(0,("ref-"+key,baseline/(key+"-on.frames.json"),True))
        for name,path,control in cases:
            content=load(path)
            frames=content if isinstance(content,list) else content["frames"]
            buf[:,split:]=rebuild(model,frames,c.data["prop"],len(buf))
            buf.tofile(scratch)
            dest=work/(name+".jsonl")
            command(["dotnet",dll,plan,scratch,dest],work,work/(name+".log"),600)
            rows=[json.loads(v) for v in dest.read_text("utf8").splitlines()]
            if len(rows)!=len(frames):raise ValueError("Truncated result")
            data=per_frame(rows,groups)
            if control:
                delta=1000*np.linalg.norm(buf[:,split:]-initial,axis=2)
                validation=compare(reference,label,rows,groups,delta)
                report["comparisons"][label]=validation
                print(label,"reference",validation,flush=True)
            summary=summarize(rows,groups)
            all_=summary["all"];hits=all_["intersections"];m=all_["minimum"]
            item=dict(inputSHA256=sha(path),label=label,first=hits[0][0] if hits else None,
                hitFrames=len(hits),pairs=all_["pairs"],hitTicks=hits,minimumMm=m["gapMm"],minimumTick=m["tick"],
                byZone=summary["byZone"])
            report["cases"][name]=item
            write(work/(name+".frames.json"),data)
            print(name,item["first"],len(hits),all_["pairs"],round(m["gapMm"],6),m["tick"],flush=True)
        scratch.unlink()
    write(work/"summary.json",report)
    return work

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample",type=Path,help="Sample folder or sample-xxx name")
    parser.add_argument("trials",type=Path)
    parser.add_argument("--glob",action="append",help="Filename mask, repeatable")
    parser.add_argument("--baseline",type=Path,help="Directory containing i-on.frames.json")
    parser.add_argument("--reference",type=Path,help="Matched full Player audit")
    args=parser.parse_args()
    if bool(args.baseline)!=bool(args.reference):parser.error("Provide both --baseline and --reference")
    trial(BASE/args.sample,args.trials,args.glob or ["*-*.json"],args.baseline,BASE/args.reference if args.reference else None)
