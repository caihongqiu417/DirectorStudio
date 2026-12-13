"""Measure skin, calibrated pads, wrist and arm after native constraint evaluation."""
from collections import Counter
import struct
import sys
from experiment import HERE, local, load, write
from summary import delta, degrees, mm
sys.path.insert(0,str(HERE.parents[2]/"grasp"))
from clearance import np, pairs, narrow, cKDTree


def integer(f):
    return struct.unpack("<i",f.read(4))[0]


def surface(f):
    pieces,materials=[],[]
    for _ in range(integer(f)):
        name=f.read(integer(f)).decode("utf8")
        count=integer(f)
        pieces.append(np.frombuffer(f.read(36*count),"<f4").reshape(count,3,3))
        materials.extend([name]*count)
    return np.vstack(pieces).astype(float),materials


def gap(hand,body,limit=.005):
    a,labels=hand
    b,_=body
    select=np.flatnonzero(np.all((a.max(1)+limit>=b.min((0,1)))&(a.min(1)-limit<=b.max((0,1))),axis=1))
    hit=Counter()
    best=np.inf
    if len(select):
        cap=min(limit,cKDTree(a[select].reshape(-1,3)).query(b.reshape(-1,3),workers=1)[0].min()+1e-8)
        for i,j in pairs(a[select],b,cap):
            k=select[i]
            sq,cross=narrow(a[k],b[j])
            best=min(best,sq.min())
            hit.update(labels[t] for t in k[cross])
    return dict(pairs=sum(hit.values()),materials=dict(hit),
                gapMm=float(np.sqrt(best)*1000) if best<=limit**2 else None)


def identity(h):
    return h["actor"]+"."+h["hand"]


def angle(p,q,r):
    xyz=lambda point:np.array([point[k] for k in "xyz"])
    u=xyz(q)-xyz(p)
    v=xyz(r)-xyz(q)
    return float(np.degrees(np.arccos(np.clip(u@v/np.linalg.norm(u)/np.linalg.norm(v),-1,1))))


def read_capture(out,label):
    plan=load(out/(label+".plan.json"))["trials"]
    full=load(out/"run.json")["rewindChecked"]
    frames=iter(load(out/(label+".states.json"))["states"])
    with (out/(label+".bin")).open("rb") as f:
        for trial in plan:
            output=[]
            for t in trial["ticks"]:
                state=next(frames)
                row=state["row"]
                assert row["tick"]==integer(f)==t and trial["tag"]==state["tag"]
                hand=[surface(f) for _ in range(4 if full else 1)]
                obj=surface(f)
                for j,palm in enumerate(row["hands"]):
                    palm["elbow"]=state["elbows"][j]
                    palm["elbowAngle"]=angle(state["shoulders"][j],palm["elbow"],palm["wrist"])
                if full:
                    stats={identity(h):gap(hand[j],obj,.02) for j,h in enumerate(row["hands"])}
                    state["handPairs"]={identity(row["hands"][i])+"|"+identity(row["hands"][j]):
                                       gap(hand[i],hand[j],1e-7)["pairs"]
                                       for i in range(4) for j in range(i+1,4)}
                else:
                    stats={trial["actor"]+"."+trial["side"]:gap(hand[0],obj)}
                state["skin"]=stats
                state["pairs"]=sum(h["pairs"] for h in stats.values())
                output.append(state)
            yield trial,output
        assert not f.read(1) and next(frames,None) is None


def compare(original,test,who):
    i=next(i for i,h in enumerate(test["row"]["hands"]) if identity(h)==who)
    changes=delta(original["row"],test["row"])
    a,b=[x["row"]["hands"][i] for x in (original,test)]
    return dict(tick=test["row"]["tick"],**test["skin"][who],
                give=test["give"],take=test["take"],elbowMm=mm(a["elbow"],b["elbow"]),
                elbowBend=b["elbowAngle"],bend=b["bend"],propMm=changes["prop"]["mm"],
                propDeg=changes["prop"]["deg"],**changes[who])


def evaluate(out):
    report={}
    for file in sorted(out.glob("early*.bin")):
        records=[]
        for task,rows in read_capture(out,file.stem):
            if "key" not in task: original={row["row"]["tick"]:row for row in rows}
            who=task["actor"]+"."+task["side"]
            results=[compare(original[row["row"]["tick"]],row,who) for row in rows]
            item=dict(task=task,rows=results)
            records.append(item)
            p=results[0]
            print(file.stem,task["tag"],"pairs",sum(q["pairs"] for q in results),
                  "gap %.3f pad %.3f %.3f wrist %.2f prop %.2f"%(
                      p["gapMm"] if p["gapMm"] is not None else 5,p["give"],p["take"],p["wristDeg"],p["propMm"]))
        report[file.stem]=records
    write(out/"measures.json",report)


if __name__=="__main__":
    evaluate(local(sys.argv[1]))
