"""Measure connected surface regions from ordinary workbench-generated project files, without loading Unity."""
import argparse
import hashlib
import json
from pathlib import Path
import cv2
import numpy as np

def examine(file):
    work=json.loads(file.read_text("utf-8-sig"))
    map_data=work["map"]
    n=map_data["resolution"]
    stage=map_data["widthMeters"]
    cells=np.asarray(map_data["referenceCells"],dtype=np.uint8).reshape(n,n)
    surfaces={}
    for surface in np.unique(cells):
        surface=int(surface)
        if surface==0:continue
        count,_,stats,centroids=cv2.connectedComponentsWithStats((cells==surface).astype(np.uint8),connectivity=4)
        components=[]
        for i in range(1,count):
            x,z,w,h,area=map(int,stats[i])
            cx,cz=centroids[i]+.5
            components.append({"cellBoundsXZWH":[x,z,w,h],"cells":area,
                               "centerXZ":[round((c/n-.5)*stage,4) for c in (cx,cz)],
                               "sizeXZ":[w*stage/n,h*stage/n]})
        surfaces[surface]=sorted(components,key=lambda item:item["centerXZ"])
    return {"project":file.name,"title":work["title"],"stageWidth":stage,"resolution":n,
            "cellMeters":stage/n,"surfaceComponents":surfaces,"cellsSha256":hashlib.sha256(cells.tobytes()).hexdigest(),
            "sourceMarks":len(map_data["referenceMarks"] or []),"sourceSeeds":len(map_data["referenceSeeds"] or []),
            "worldRegions":map_data.get("regions"),"routes":(map_data.get("topology") or {}).get("lanes") or [],
            "placements":map_data.get("placements") or []}

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files",nargs="+",type=Path);parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    args.output.write_text(json.dumps([examine(f) for f in args.files],indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
