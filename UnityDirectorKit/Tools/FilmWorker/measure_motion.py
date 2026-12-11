"""Summarize actual SDK and camera poses from finished path-tracing frames."""
import argparse
import json
import math
from pathlib import Path

def distance(a,b):
    return math.dist([a[k] for k in "xyz"],[b[k] for k in "xyz"])

def summarize(path):
    data=json.loads(path.read_text("utf-8-sig"))
    frames=data["frames"]
    neighbours=list(zip(frames,frames[1:]))
    return dict(frames=len(frames),fullySampled=all(f["firstIteration"]==1 and f["lastIteration"]==data["samples"] for f in frames),
                skinnedParts=data["skinnedParts"],terrainTextures=data["terrainTextures"],sky=data["sky"],projectCast=data["projectCast"],
                elapsedSeconds=data["elapsedSeconds"],sampleCount=data["samples"],
                actorRootTravelMeters=[sum(distance(a["actorRoots"][i],b["actorRoots"][i]) for a,b in neighbours) for i in range(data["projectCast"])],
                actorHandTravelMeters=[sum(distance(a["actorHands"][i],b["actorHands"][i]) for a,b in neighbours) for i in range(data["projectCast"])],
                cameraTravelMeters=sum(distance(a["camera"],b["camera"]) for a,b in neighbours),
                verticalFovDegrees=[min(f["verticalFov"] for f in frames),max(f["verticalFov"] for f in frames)],
                skillFrames=sum(f["skillTriangles"]>0 for f in frames),maxSkillTriangles=max(f["skillTriangles"] for f in frames),
                scope="Root and attached hand paths from the workbench timeline. PNGs are the independent final pixels.")

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review",required=True,type=Path)
    parser.add_argument("--out",required=True,type=Path)
    args=parser.parse_args()
    result={name:summarize(args.review/name/"frames/report.json") for name in ["slope","coast"]}
    args.out.write_text(json.dumps(result,indent=2),encoding="utf-8")
