"""Cross-check measurements, including undo and backwards sampling, without a viewer."""
from setup_skin import OUT, RUN, SOLVE, load, save
from take import Take, cases, np, MM, angles
from kinematics import length
from audit import maxima
import hashlib


def record(take,job):
    raw=take.joints("before")
    j=take.joints(job)
    assert np.all(np.isfinite(j))
    arms=[]
    for i,name in enumerate(take.order):
        arm=j[:,i]
        m=angles(arm)
        m["elbowOffsetMm"]=length(arm[:,1,:3]-raw[:,i,1,:3])*MM
        m["wristOffsetMm"]=length(arm[:,2,:3]-raw[:,i,2,:3])*MM
        m["elbowTravelMm"]=np.r_[0,length(np.diff(arm[:,1,:3],axis=0))*MM]
        for joint,label in [(1,"elbow"),(2,"wrist")]:
            m[label+"SecondDiffMm"]=np.r_[0,length(np.diff(arm[:,joint,:3],axis=0,n=2))*MM,0]
        d={k:{"peak":v["peak"],"tick":v["tick"]} for k,v in maxima(m).items()}
        arms.append(dict(hand=name,metrics=d))
    fixed=length(j[:,:,4:,:3]-raw[:,:,4:,:3])
    record=dict(arms=arms,bodyOffsetMm=float(fixed.max()*MM))
    if job!="source":
        rows=read(take,job)
        pairs=["-".join(map(str,sorted(take.active)))]+[str(k)+"-4" for k in take.active]
        record["contact"]=[{k:r[k] for k in ("tick","padsMm","owner","object","hands")} |
                           dict(gapsMm={k:r["pairs"][k]["gapMm"] for k in pairs})
                           for r in rows if abs(r["tick"]-take.exchange)<=9]
        record["minimumMm"]={k:min((v["pairs"][k]["gapMm"],v["tick"]) for v in rows) for k in rows[0]["pairs"]}
        record["supportGapMm"]=max(r["supportGapMm"] for r in rows if "supportGapMm" in r)
        record["supportPadMm"]=max(r["supportPadMm"] for r in rows if "supportPadMm" in r)
    return record


def read(take,job):
    return load(OUT/job/f"{take.index}-audit.json")["rows"]


def check(take):
    print(take.name)
    delta=take.match("archive","before")
    assert delta<.001
    assert not load(OUT/"before/summary.json")[take.index]["archivedDifferences"]
    undo=take.match("before","undo")
    reverse=take.match("swept","rewind")
    assert undo<.001 and reverse<.001
    baseline,edit,rewind,swap,miss=[read(take,label) for label in ("before","swept","rewind","swap","miss")]
    assert all(len(r["pairs"])==10 for r in edit)
    assert not any(r["object"] or r["hands"] for rows in (edit,rewind,swap,miss) for r in rows)
    assert not any(r["owner"]!=None for r in miss)
    gapError=max(abs(r["pairs"][k]["gapMm"]-other["pairs"][k]["gapMm"])
                 for rows in (rewind,swap) for r,other in zip(edit,rows,strict=True) for k in r["pairs"])
    # The wrist stays pinned. Weights from the forearm can still move a pad.
    supportError={}
    for key in ("supportGapMm","supportPadMm"):
        changes=[(abs(r[key]-s[key]),s["tick"]) for r,s in zip(baseline,edit,strict=True) if s["owner"]!=None]
        supportError[key]=max(changes)
        assert max(r[key] for r in edit if key in r)<=max(r[key] for r in baseline if key in r)+.001
    assert gapError<.001
    shot=load(OUT/"swept/project.json")["takes"][take.index]
    rig=take.joints("swept")
    tracking=max(float(length(rig[k["tick"],take.order.index(k["hand"]),2,:3]-k["wrist"])*MM)
                 for k in shot["keys"])
    moved=min(r["pairs"][f"{j}-4"]["gapMm"] for r in miss for j in range(4))
    measured={name:record(take,name) for name in ("source","before","first","final","swept")}
    for name,report in measured.items():
        print(name,[" ".join(f"{k} {a[k]['peak']:.2f} F{a[k]['tick']}" for k in
                    ("bend","relative","elbowTravelMm","elbowOffsetMm","wristOffsetMm"))
                    for i in take.active for a in [report["arms"][i]["metrics"]]])
    for i in range(4):
        for k in ("bend","relative","world","arm","elbowTravelMm","travelMm"):
            m=lambda job:measured[job]["arms"][i]["metrics"][k]["peak"]
            assert m("swept")<=m("before")+.001,(i,k,m("swept"),m("before"))
    assert measured["swept"]["bodyOffsetMm"]<.001
    rows=load(OUT/f"{take.index}-between.json")
    def where(records):
        return {(r["frame"],k) for r in records for k in r["hits"]}
    extra=where(rows["swept"])-where(rows["before"])
    assert not extra
    assert all(a.endswith("-4") for _,a in where(rows["swept"]))
    attached=load(OUT/f"{take.index}-attached.json")["swept"]
    print("archive / undo / reverse / distance / support / target error mm",delta,undo,reverse,gapError,supportError,tracking)
    print("miss min mm",moved,"between",len(rows["before"]),len(rows["final"]),len(rows["swept"]),len(attached))
    return dict(name=take.name,order=take.order,active=take.active,archiveMm=delta,undoMm=undo,reverseMm=reverse,
                maxGapDifferenceMm=gapError,maxSupportDifferenceMm=supportError,maxTargetErrorMm=tracking,
                missMinimumMm=moved,subframes=rows,extraSubframePairs=sorted(extra),attached=attached,versions=measured)


if __name__=="__main__":
    result=[check(Take(c)) for c in cases()]
    paths=[RUN/"report.json",SOLVE/"solver.json",OUT/"swept/project.json"]
    save("review.json",dict(sha256={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths},takes=result))
