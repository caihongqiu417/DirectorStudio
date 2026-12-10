"""Measure source gates and compare the current walk cycle distance against a held-out shoe."""
import argparse
import json
from pathlib import Path
import numpy as np


def positions(table, bone):
    return np.column_stack([table[bone + axis] for axis in "XYZ"])


def window(phase, points, fraction):
    # Work on intervals between adjacent curve samples to avoid the end-to-start seam.
    mid_height = (points[:-1,1] + points[1:,1]) * .5
    ground = mid_height <= np.quantile(mid_height, fraction)
    local_delta = np.diff(points[:, [0, 2]], axis=0)
    dp = np.diff(phase)
    return ground, local_delta, dp


def holdout(data, train, test, fraction):
    train_low, d, dp = window(data["phase"],positions(data,train+"Sole"),fraction)
    ratio = -d[:,1] / dp
    used = train_low & (ratio > 0)
    if np.sum(used) < 2: raise ValueError("No grounded backward swing for "+train)
    fitted = float(np.median(ratio[used]))
    low, delta, dp = window(data["phase"],positions(data,test+"Sole"),fraction)
    interval=np.flatnonzero(low)
    def metrics(distance):
        horizontal=delta.copy()
        horizontal[:,1] += dp*distance
        # Physical slip speed for a route covering 1.4 metres/second. Each section spans D*dPhase/1.4 seconds.
        path=np.linalg.norm(horizontal[low],axis=1)
        seconds=distance*dp[low]/1.4
        return {"cycleMeters":distance,"pathDuringLowPhaseM":float(path.sum()),
                "meanHorizontalSpeedMpsAt1_4":float(path.sum()/seconds.sum()),
                "rmsHorizontalSpeedMpsAt1_4":float(np.sqrt(np.sum((path/seconds)**2*seconds)/np.sum(seconds))),
                "lateralPathM":float(np.sum(abs(horizontal[low,0])))}
    return {"fitFoot":train,"heldOutFoot":test,"lowFraction":fraction,"fitIntervals":int(used.sum()),
            "testIntervals":len(interval),"testPhaseCoverage":float(dp[low].sum()),
            "current":metrics(1.35),"estimated":metrics(fitted)}


def source_query(table,scale,wanted_speed,wanted_rise):
    # Downsample the actual 120-Hz frames to the 24-Hz feature cadence used by the old matcher.
    idx=np.rint(np.arange(0,table["t"][-1],1/24)/table["t"][1]).astype(int)
    idx=np.minimum(idx,len(table)-1)
    root=positions(table,"root")[idx]*scale
    ankles=[positions(table,foot+"Ankle")[idx]*scale for foot in ["left","right"]]
    floor=np.minimum(ankles[0][:,1],ankles[1][:,1])
    rows=np.arange(len(idx)-5)
    a=np.maximum(0,rows-3);b=np.minimum(len(idx)-1,rows+3);rate=24/(b-a)
    speeds=np.linalg.norm((root[b]-root[a])[:,[0,2]],axis=1)*rate
    rises=floor[np.minimum(len(idx)-1,rows+8)]-floor[rows]
    cost=((speeds-wanted_speed)/.65)**2+((rises-wanted_rise)/.12)**2
    i=np.argmin(cost)
    return {"speedQueryMps":wanted_speed,"riseQueryMeters":wanted_rise,"sourceFrame":int(idx[i]),"sourceSeconds":float(table["t"][idx[i]]),
            "candidateCount":int(len(rows)),"selectedSpeedMps":float(speeds[i]),"selectedRiseM":float(rises[i]),"cost":float(cost[i]),
            "leftAnkleLowSpeed":bool(np.linalg.norm(ankles[0][b[i]]-ankles[0][a[i]])*rate[i]<.35),
            "rightAnkleLowSpeed":bool(np.linalg.norm(ankles[1][b[i]]-ankles[1][a[i]])*rate[i]<.35)}


def main(folder):
    report=json.loads((folder/"player.json").read_text("utf-8-sig")); out={"rigs":{}, "sourceQueries":[]}
    for rig in report["rigs"]:
        label=rig["actor"];data=np.genfromtxt(folder/(label+"-cycle.csv"),delimiter=",",names=True)
        raw=np.genfromtxt(folder/(label+"-native.csv"),delimiter=",",names=True)
        model={}
        for foot in ["left","right"]:
            actual=positions(raw,foot+"Sole")
            model[foot+"SoleHeightRangeM"]=[float(v) for v in [actual[:,1].min(),actual[:,1].max()]]
            model[foot+"MinHeightFrame"]=int(np.argmin(actual[:,1]))
        model["minYIsPointVsFlatPlane"]=True
        model["noNewCapturedFramesFromResampling"]=True
        model["rig"]=rig
        model["ab"]=[holdout(data,train,test,p) for p in [.25,.35,.45] for train,test in [("left","right"),("right","left")]]
        out["rigs"][label]=model
        for source in report["sources"]:
            data_src=np.genfromtxt(folder/(Path(source["file"]).stem+"-source.csv"),delimiter=",",names=True)
            scale=(rig["measuredLeftLegMeters"]+rig["measuredRightLegMeters"])/(source["restLeftLegUnits"]+source["restRightLegUnits"])
            out["sourceQueries"].append({"rig":label,"clip":source["file"],"sourceUnitsToRoleMeters":scale,
               "profileDisplacementFromFirstToLastM":{k.replace("Units",""): [source[k][a]*scale for a in "xyz"] for k in ["rootDisplacementUnits","leftAnkleDisplacementUnits","rightAnkleDisplacementUnits"]},
               "example":source_query(data_src,scale,1.0,0 if source["file"]=="82_08.bvh" else .05)})
    (folder/"gait-review.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    for label,rig in out["rigs"].items():
        print(label,"foot range",rig["leftSoleHeightRangeM"],rig["rightSoleHeightRangeM"])
        for row in rig["ab"]:
            print(row["lowFraction"],row["fitFoot"],*(round(row["estimated"][k],3) for k in ["cycleMeters","meanHorizontalSpeedMpsAt1_4"]),round(row["current"]["meanHorizontalSpeedMpsAt1_4"],3))
    for q in out["sourceQueries"]: print(q["rig"], q["clip"], q["example"],q["profileDisplacementFromFirstToLastM"]["rootDisplacement"])


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("folder",type=Path)
    main(p.parse_args().folder)
