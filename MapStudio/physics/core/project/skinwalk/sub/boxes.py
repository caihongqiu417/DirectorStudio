"""Separate the prop envelope and the performer's proxy at the first positive impulse."""
from check import load, local, compact, rebuild, np, Cloud, BASE, write
from pathlib import Path
import argparse, tempfile, itertools
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation
from verify import narrow, pairs

corners=np.array(list(itertools.product([-0.5,0.5],repeat=3)))
faces=ConvexHull(corners).simplices
def box(size,position,rotation):
    return (Rotation.from_quat(rotation).apply(corners*size)+position)[faces]

def actor_boxes(parts,step,zone,margin):
    i=step["tick"]
    t=step["step"]/step["steps"]
    out=[]
    for segment in parts["segments"]:
        if segment["joint"]!=zone:continue
        for p in segment["pieces"]:
            if p.get("sites"):raise ValueError("Box test requires box pieces")
            a,b=np.asarray(p["position"])[[max(i-1,0),i]]
            q,r=np.asarray(p["rotation"])[[max(i-1,0),i]]
            if q@r<0:r=-r
            out.append(box(np.array(p["size"])+2*margin,a+t*(b-a),q+t*(r-q)))
    return np.vstack(out)

def gap(a,b):
    # Any distance to the other surface from an included vertex is an upper bound.
    p=a.reshape(-1,3)
    k=np.argmin(np.sum((p-b.mean((0,1)))**2,axis=1))
    bound=np.sqrt(narrow(np.broadcast_to(p[k],b.shape),b)[0].min())+1e-8
    minimum=np.inf
    for i,j in pairs(a,b,bound):
        d,_=narrow(a[i],b[j])
        minimum=min(minimum,d.min())
    if not np.isfinite(minimum):raise ValueError("Empty candidate set")
    return float(np.sqrt(minimum)*1000)

def inspect(sample,source,fit,stored,trace,summary,margin):
    report={}
    for name,d in summary["cases"].items():
        if not d["resolved"]:continue
        key=d["label"].split("-")[1]
        c=Cloud(sample/d["label"])
        arrays,groups,ids,split=compact(c)
        base=np.ascontiguousarray(c.world[:,ids,:])
        model=local(c,base[:,split:])
        parts=load(fit/("walk-"+key+".json"))
        if parts["sampleSHA256"]!=load(sample/"run.json")["sources"][d["label"]]["sha256"]:
            raise ValueError("Piece binding mismatch")
        spec=load(source/(key+".original.take.json"))["native"]["spec"]
        raw=load(trace/(name+".json"))
        first=next(s for s in raw["subframes"] if s["impulses"])
        j=first["impulses"][0]["joint"]
        i=first["tick"];t=first["step"]/first["steps"]
        a=base[max(0,i-1),:split].astype(float)
        skin=(a+(base[i,:split]-a)*t).astype("<f4").astype(float)*[-1,1,1]
        shoe=skin[np.vstack(arrays[1:])[:,:3]]
        pieces=actor_boxes(parts,first,j,margin)
        origin=first["position"]+Rotation.from_quat(first["rotation"]).apply(spec["center"])
        b=box(spec["size"],origin,first["rotation"])
        mesh=rebuild(model,[dict(first,tick=0)],c.data["prop"],1)[0].astype("<f4").astype(float)*[-1,1,1]
        prop=mesh[arrays[0][:,:3]-split]
        current=dict(tick=i,step=first["step"],joint=j,skinToMeshMm=gap(shoe,prop),
            skinToBoxMm=gap(shoe,b),piecesToMeshMm=gap(pieces,prop),piecesToBoxMm=gap(pieces,b))
        if abs(current["skinToMeshMm"]-d["resolved"][0]["gapMm"])>1e-5:raise ValueError("Initial gap mismatch")
        report[name]=current
        print(name,current,flush=True)
    write(stored/"gaps.json",report)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("sample",type=Path)
    p.add_argument("source",type=Path)
    p.add_argument("fit",type=Path)
    p.add_argument("trace",type=Path)
    p.add_argument("checked",type=Path)
    p.add_argument("--margin-mm",type=float,default=0.)
    a=p.parse_args()
    root=BASE/"sub"
    saved=Path(tempfile.mkdtemp(prefix="boxes-",dir=root))
    print(saved,flush=True)
    inspect(BASE/a.sample,a.source,a.fit,saved,root/a.trace,load(root/a.checked/"summary.json"),a.margin_mm*.001)
