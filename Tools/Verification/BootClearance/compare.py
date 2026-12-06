"""按相同实机帧对照两条腿、同一靴面顶点、骨盆和源动作支撑区间。"""
import csv
import json
import math
from pathlib import Path
import statistics
import sys


def rows(path):
    with (path/"boots.csv").open(encoding="utf-8-sig") as data:
        return {(r["take"],int(r["frame"]),int(r["side"]),r["reverse"]=="True"):r
                for r in csv.DictReader(data) if r.get("markerZ")}


def xyz(row,name):
    return tuple(float(row[name+axis]) for axis in "XYZ")


def compare(before,after):
    old,new=rows(before),rows(after)
    report={}
    for take in sorted({k[0] for k in new}):
        keys=sorted(k for k in old.keys()&new.keys() if k[0]==take and not k[-1])
        if not keys:continue
        info={}
        def stats(values):
            return [round(min(values),2),round(statistics.median(values),2),round(max(values),2)] if values else []
        for label,data in (("before",old),("after",new)):
            gaps=[float(data[k]["gap"])*1000 for k in keys]
            worst=keys[gaps.index(min(gaps))]
            def knee(k,n):
                return float(data[(k[0],k[1]-n,k[2],False)]["kneeDegrees"])
            angles=[abs(knee(k,0)-knee(k,1)) for k in keys if k[1]>0]
            accel=[abs(knee(k,0)-2*knee(k,1)+knee(k,2)) for k in keys if k[1]>1]
            info[label]=dict(worstMm=round(min(gaps),2),frame=worst[1],side=worst[2],below5mm=sum(x<-5 for x in gaps),
                kneeAbsDegPerFrame=stats(angles),kneeAbsDegPerFrameSquared=stats(accel))
        planted=[];air=[];kneeDiff=[];reverse=[];weightedSwing=[];lift=[];bothAir=[];addedAngularSpeed=[]
        for k in keys:
            _,f,side,_=k
            pair=(take,f,1-side,False)
            if pair not in old or pair not in new: continue
            a,b=old[k],new[k]
            if f:
                prev=(take,f-1,side,False)
                av=float(a["kneeDegrees"])-float(old[prev]["kneeDegrees"])
                bv=float(b["kneeDegrees"])-float(new[prev]["kneeDegrees"])
                kneeDiff.append(abs(bv-av));addedAngularSpeed.append(abs(bv)-abs(av))
            # 摆动靴在原版穿面时，比较另一只承重靴的同一蒙皮点。
            if float(a["gap"])<-.005 and float(old[pair]["weight"])>.8:
                p=xyz(old[pair],"marker");q=xyz(new[pair],"marker")
                planted.append(math.hypot(p[0]-q[0],p[2]-q[2])*1000)
            if take.endswith("-jump") and min(float(a["source"]),float(old[pair]["source"]))>.05:
                air.append(1000*math.dist(xyz(a,"ankle"),xyz(b,"ankle")))
                bothAir.append((f,min(float(b["gap"]),float(new[pair]["gap"]))*1000))
            if float(a["gap"])<-.005 and float(a["weight"])<.1 and float(old[pair]["weight"])>.8:
                weightedSwing.append([(float(x["gap"])-float(a["source"]))*1000 for x in (a,b)])
            rb=new.get((take,f,side,True))
            if rb:reverse.append(1000*math.dist(xyz(b,"ankle"),xyz(rb,"ankle")))
            if take=="Sintel-slope-raised":
                level=new.get(("Sintel-slope",f,side,False))
                if level:lift.append(abs(float(b["gap"])-float(level["gap"])-.42)*1000)
        info.update(maxAddedKneeSpeedDeg=round(max(addedAngularSpeed,default=0),2),maxKneeSpeedChangeDeg=round(max(kneeDiff,default=0),2),
                    oppositePlantedMarkerXZmm=stats(planted),oppositePlantedSamples=len(planted),
                    originalAirborneAnkleShiftMm=stats(air),airborneFrames=len(set(f for f,_ in bothAir)),airborneGapsMm=stats([x for _,x in bothAir]),
                    reverseAnkleErrorMm=stats(reverse),raisedResidualMm=stats(lift),sourceSwingErrorMmBeforeAfter=[stats(list(c)) for c in zip(*weightedSwing)],
                    pelvisChangeMm=round(max(abs(float(old[k]["hip"])-float(new[k]["hip"]))*1000 for k in keys),4),
                    renderColliderDiffMm=round(max(abs(float(new[k]["rayGap"])-float(new[k]["gap"]))*1000 for k in keys),4))
        report[take]=info
    return report


if __name__=="__main__":
    report=compare(Path(sys.argv[1]),Path(sys.argv[2]))
    s=json.dumps(report,ensure_ascii=False,indent=2)
    if len(sys.argv)>3:Path(sys.argv[3]).write_text(s,encoding="utf8")
    else: print(s)
