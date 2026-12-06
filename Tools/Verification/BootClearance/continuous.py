"""核对连续地形、木阶退让区、两具骨架腾空和正式 Seek 的耗时。"""
import argparse
import csv
import json
import math
from pathlib import Path
import statistics

from compare import compare, rows, xyz


def timings(path):
    times={}
    with (path/"timing.csv").open() as f:
        for row in csv.DictReader(f):
            times.setdefault(row["take"],[]).append(float(row["msPerSeek"]))
    return {name:[round(v,4) for v in values] for name,values in times.items()}


def crossings(old,new,take):
    keys=sorted(k for k in new if k[0]==take and not k[-1] and k[2]==0)
    weights=[float(new[k]["moduleBlend"]) for k in keys]
    error=[];angular=[];edge=[];added=[]
    for i,k in enumerate(keys):
        if i==0:continue
        for side in (0,1):
            current=(take,i,side,False);previous=(take,i-1,side,False)
            a,b=old[current],new[current]
            rotation=lambda x:float(x["kneeDegrees"])
            oldAngle=rotation(a)-rotation(old[previous])
            newAngle=rotation(b)-rotation(new[previous])
            if weights[i]==0:
                error.append(1000*math.dist(xyz(a,"ankle"),xyz(b,"ankle")))
                angular.append(abs(rotation(a)-rotation(b)))
            if 0<weights[i]<1 or 0<weights[i-1]<1:
                added.append(abs(newAngle)-abs(oldAngle))
            if (weights[i]==0)!=(weights[i-1]==0) or (weights[i]==1)!=(weights[i-1]==1):
                edge.append(dict(frame=i,side=side,fromWeight=round(weights[i-1],4),toWeight=round(weights[i],4),
                    oldKneeDeltaDegrees=round(oldAngle,3),newKneeDeltaDegrees=round(newAngle,3)))
    return dict(firstWeight=round(weights[0],4),lastWeight=round(weights[-1],4),fullFrames=weights.count(1.),
        oldSolverFrames=weights.count(0.),transitionFrames=sum(0<v<1 for v in weights),
        maxWeightChange=round(max(abs(a-b) for a,b in zip(weights,weights[1:])),4),
        oldSolverAnkleMaxErrorMm=round(max(error,default=0),4),oldSolverKneeMaxErrorDegrees=round(max(angular,default=0),4),
        maxAddedKneeSpeedDuringTransition=round(max(added,default=0),3),boundaries=edge)


def report(root):
    old,new=rows(root/"stock"),rows(root/"continuous")
    if set(old)!=set(new):raise ValueError("采样帧、演员或倒拖范围不同")
    metrics=compare(root/"stock",root/"continuous")
    transitions={name:crossings(old,new,"Sintel-"+name) for name in ("approach","leave","module","far")}
    oldTime=timings(root/"timing-stock");newTime=timings(root/"timing-continuous")
    seek={name:dict(before=before,after=newTime[name],medianBeforeMs=round(statistics.median(before),4),
        medianAfterMs=round(statistics.median(newTime[name]),4)) for name,before in oldTime.items()}
    farKeys=[k for k in new if k[0]=="Sintel-far"]
    farError=max(math.dist(xyz(new[k],"ankle"),xyz(new[("Sintel-studio",*k[1:])],"ankle")) for k in farKeys)*1000
    return dict(motion=metrics,crossings=transitions,seek=seek,farVsEmptyStudioAnkleMm=round(farError,4))

def verify(result):
    for actor in ("Sintel","Einar"):
        for terrain in ("studio","slope"):
            name=actor+"-"+terrain
            motion=result["motion"][name]
            if motion["after"]["worstMm"] < -2 or motion["oppositePlantedMarkerXZmm"][-1]>1:
                raise AssertionError(name+" 鞋面穿入超过 2 mm 或对侧支撑点水平偏移超过 1 mm")
            if motion["after"]["kneeAbsDegPerFrame"][-1]>motion["before"]["kneeAbsDegPerFrame"][-1]+.5:
                raise AssertionError(name+" 最大膝角变化大于 08")
        jump=result["motion"][actor+"-jump"]
        if jump["airborneFrames"]<5 or jump["originalAirborneAnkleShiftMm"][-1]>.01:
            raise AssertionError(actor+" 原跳跃腾空轨迹有变化")
    for name in ("approach","leave","module"):
        section=result["crossings"][name]
        if section["transitionFrames"]<5 or not section["oldSolverFrames"] or section["oldSolverAnkleMaxErrorMm"]>.05:
            raise AssertionError(name+" 未保留木阶边缘的原有踝点或缺少过渡帧")
        if max(abs(t["newKneeDeltaDegrees"]-t["oldKneeDeltaDegrees"]) for t in section["boundaries"])>2:
            raise AssertionError(name+" 开始或结束混合时新增膝角变化超过 2 度")
    if result["farVsEmptyStudioAnkleMm"]>.01 or result["crossings"]["far"]["fullFrames"]!=109:
        raise AssertionError("远处的道具改变了本地走步")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("root",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    result=report(args.root)
    args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n","utf8")
    verify(result)
