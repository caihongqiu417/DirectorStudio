"""Measure horizontal shoe travel, true sole penetration and knee behaviour over a complete take."""
import csv
import json
import math
from pathlib import Path
from statistics import median, quantiles
import sys


def p95(values):
    return quantiles(values,n=100,method="inclusive")[94] if len(values)>1 else max(values,default=0)


def analyse(rows):
    horizontal=[]; swing=[]; vertical=[]; changes=[]; kneeChanges=[]; kneeAngles=[]; swingGaps=[]; plantedGaps=[]
    for i,row in enumerate(rows):
        phase=max(row["heelWeight"],row["ballWeight"])
        if phase>=.65:plantedGaps.append(abs(row["gap"])*100)
        elif phase<=.25:swingGaps.append(row["gap"]*100)
        kneeAngles.append(row["kneeAngle"])
        if i<2:continue
        a=rows[i-2];assert a["side"]==row["side"] and row["frame"]==a["frame"]+1
        kneeChanges.append(abs(row["kneeAngle"]-a["kneeAngle"]))
        for key in ("heel","ball"):
            w=key+"Weight";p=row[key];old=a[key]
            travel=100*math.hypot(p["x"]-old["x"],p["z"]-old["z"])
            if min(a[w],row[w])>=.65:
                horizontal.append(travel);changes.append((travel,row["frame"],row["side"],key))
            elif max(a[w],row[w])<=.25:swing.append(travel)
    lows=[min(a["gap"],b["gap"])*100 for a,b in zip(rows[::2],rows[1::2])]
    times={name:round(p95([v for v,f,_,_ in changes if low<=f<=high]),4) for name,low,high in
           (("outwardP95",1,40),("turnP95",41,56),("returnP95",57,96))}
    return dict(stances=len(horizontal),p95Cm=round(p95(horizontal),4),medianCm=round(median(horizontal),4),
                maxCm=round(max(horizontal),4),swingMedianCm=round(median(swing),4),swingFootHeightMedianCm=round(median(swingGaps),4),
                lowerFootMinCm=round(min(lows),4),lowerFootMaxCm=round(max(lows),4),stanceGapP95Cm=round(p95(plantedGaps),4),
                kneeMaxDegrees=round(max(kneeAngles),4),kneeChange95Degrees=round(p95(kneeChanges),4),
                nearStraightFootFrames=sum(a>175 for a in kneeAngles),largestSupportDisplacement=max(changes),
                evaluateMsMedian=round(median(r.get("evaluationMs",0) for r in rows[::2]),3),**times)


def main():
    folder=Path(sys.argv[1]);data=json.loads((folder/"result.json").read_bytes())
    rows=data.pop("rows");assert not data["error"] and len(rows)==776
    table=[]
    for actor in ("Einar","Knight"):
        data[actor]={}
        for mode in (False,True):
            batch=[r for r in rows if r["actor"]==actor and r["locked"]==mode]
            data[actor]["on" if mode else "off"]=analyse(batch)
            for r in batch:
                flat={k:v for k,v in r.items() if not isinstance(v,dict)}
                for m in ("heel","ball","root","knee"):
                    for k,v in r[m].items():flat[m+"_"+k]=round(v,7)
                table.append(flat)
    with (folder/"frames.csv").open("w",newline="",encoding="utf8") as f:
        w=csv.DictWriter(f,fieldnames=table[0]);w.writeheader();w.writerows(table)
    (folder/"summary.json").write_text(json.dumps(data,indent=2,ensure_ascii=False)+"\n",encoding="utf8")
    print(json.dumps(data,indent=2,ensure_ascii=False),flush=True)
    for rig in ("Einar","Knight"):
        old,new=data[rig]["off"],data[rig]["on"]
        assert old["stances"]==new["stances"] and new["p95Cm"]<old["p95Cm"] and new["turnP95"]<old["turnP95"]
        assert new["stanceGapP95Cm"]<2 and new["lowerFootMinCm"]>-2
    assert max(data[k] for k in ("rewind","unknownMotion","removedDeck","footPriority","handPriority"))<.0001
    assert .04<data["translatedDeck"]<.06 and abs(data["heldAgainstSlidingDeck"])<.002


if __name__=="__main__":main()
