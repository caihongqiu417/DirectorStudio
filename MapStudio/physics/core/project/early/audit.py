"""Four hands, six hand pairs, calibrated pads and post-release invariance."""
import sys
from experiment import doc, local, load, write, sha, folder, ORIGINAL
from metrics import read_capture, identity, delta, mm, integer, surface, np


def verify_tail(first,second,start,length):
    # Reimporting a fresh character can alter the last bits of skinned vertex
    # coordinates. Keep this separate from exact world pose and prop checks.
    maximum=0
    assert first.stat().st_size==second.stat().st_size
    size,remainder=divmod(first.stat().st_size,length)
    assert remainder==0
    with first.open("rb") as left,second.open("rb") as right:
        left.seek(size*start)
        right.seek(size*start)
        for tick in range(start,length):
            assert integer(left)==integer(right)==tick
            for i in range(5):
                a,names=surface(left)
                b,other=surface(right)
                assert names==other and a.shape==b.shape
                if i==4:assert np.array_equal(a,b)
                elif not np.array_equal(a,b):
                    maximum=max(maximum,float(np.max(np.linalg.norm(a-b,axis=-1)))*1000)
    return maximum


def series(seq,index):
    rows=[state["row"] for state in seq]
    name=identity(rows[0]["hands"][index])
    motion=[]
    for previous,current in zip(rows,rows[1:]):
        old,new=previous["hands"][index],current["hands"][index]
        flags=delta(previous,current)[name]
        motion.append(dict(tick=current["tick"],elbowStepMm=mm(new["elbow"],old["elbow"]),
                         elbowStepDeg=abs(new["elbowAngle"]-old["elbowAngle"]),
                         wristBendStepDeg=abs(new["bend"]-old["bend"]),bendDeg=new["bend"],**flags))
    peak={}
    for k in motion[0]:
        if k=="tick": continue
        row=max(motion,key=lambda item:item[k])
        peak[k]=dict(tick=row["tick"],value=row[k])
    return dict(name=name,peak=peak,steps=motion)


def analyse(run,index):
    before,after=(f"early{index}-"+s for s in ("before","after"))
    source=run/(before+".directorpack")
    edited=run/(after+".directorpack")
    saved=doc(edited)
    original=doc(source)
    cue,=original["handoffs"]
    cut=cue["carryEnd"]
    assert sha(ORIGINAL/f"{index}.directorpack")==sha(source)
    added=[]
    for a,b in zip(original["actors"],saved["actors"],strict=True):
        for key in b["poses"][len(a["poses"]):]:
            added.append(dict(actor=a["id"],key=key))
        b["poses"]=b["poses"][:len(a["poses"])]
    assert saved==original
    series_by_name={}
    stats={}
    for variant,name in (("before",before),("after",after)):
        (_,rows),=list(read_capture(run,name))
        for row in rows:
            assert row.pop("tag")==variant
        series_by_name[variant]=rows
        stats[variant]=dict(bodyPairs=sum(x["pairs"] for x in rows),
            handPairs=sum(sum(x["handPairs"].values()) for x in rows),
            handPeaks=[series(rows,i) for i in range(4)],frames=rows)
        print(name,stats[variant]["bodyPairs"],stats[variant]["handPairs"],flush=True)
    base=series_by_name["before"]
    test=series_by_name["after"]
    assert len(base)==len(test)==original["duration"]
    def same(a,b):
        return all(a[k]==b[k] for k in ("row","give","take","shoulders","elbows","pairs","handPairs"))
    assert all(same(a,b) for a,b in zip(base[cue["frame"]:],test[cue["frame"]:]))
    skinDelta=verify_tail(run/(before+".bin"),run/(after+".bin"),cue["frame"],original["duration"])
    changes={}
    for t,(a,b) in enumerate(zip(base,test)):
        assert a["row"]["owner"]==b["row"]["owner"]
        if same(a,b):continue
        shifts=delta(a["row"],b["row"])
        for j,h in enumerate(a["row"]["hands"]):
            z=b["row"]["hands"][j]
            shifts[identity(h)].update(elbowMm=mm(h["elbow"],z["elbow"]),
                elbowDeg=abs(z["elbowAngle"]-h["elbowAngle"]),bendDeg=abs(z["bend"]-h["bend"]))
        changes[t]=dict(motion=shifts, giverPad=[a["give"],b["give"]],receiverPad=[a["take"],b["take"]],
                        handPairs=[sum(a["handPairs"].values()),sum(b["handPairs"].values())],
                        objectPairs=[a["pairs"],b["pairs"]])
    return dict(index=index,source=sha(source),copy=sha(edited),edits=added,changes=changes,
                intactFromExchange=True,intactRelease=True,maxSkinDeltaAfterExchangeMm=skinDelta,
                rewindExact=True,**stats)


if __name__=="__main__":
    run=local(sys.argv[1])
    info=load(run/"run.json")
    assert info["nullGfx"] and info["rewindChecked"]
    destination=folder("audit")
    print(destination,flush=True)
    for i in range(2):
        data=analyse(run,i)
        write(destination/f"{i}.json",data)
