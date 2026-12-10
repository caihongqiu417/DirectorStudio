"""Measure visible pools in the default unlit 24 m stage seen by the Windows workbench's overhead camera."""
import argparse
import json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image


def visible_water(screenshot, width_m=24):
    rgb=np.asarray(Image.open(screenshot).convert("RGB"))
    # This fixed crop is the actual 1360×820 Windows workbench capture, excluding the inspector and transport.
    if rgb.shape!=(820,1360,3):raise ValueError("Capture the 1360×820 workbench window at native size.")
    hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
    crop=np.zeros(hsv.shape[:2],np.uint8)
    crop[128:644,430:1352]=255
    soil=cv2.inRange(hsv,(35,25,35),(89,255,255))&crop
    largest=max(cv2.findContours(soil,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0],key=cv2.contourArea)
    hull=cv2.convexHull(largest)
    outline=cv2.approxPolyDP(hull,.015*cv2.arcLength(hull,True),True).reshape(-1,2)
    if len(outline)!=4:raise ValueError(f"Expected four visible stage corners, found {outline.tolist()}")
    rows=sorted(outline.tolist(),key=lambda point:point[1])
    corners=np.float32(sorted(rows[:2])+sorted(rows[2:]))  # TL, TR, BL, BR
    edge=720
    H=cv2.getPerspectiveTransform(corners,np.float32([[0,0],[edge,0],[0,edge],[edge,edge]]))
    # Exclude green ground and the dark window backdrop. Surface materials and light must match the recorded fixtures.
    water=cv2.inRange(hsv,(93,125,48),(110,255,255))&crop
    flat=cv2.warpPerspective(water,H,(edge,edge),flags=cv2.INTER_NEAREST)
    islands=cv2.findContours(flat,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
    pools=[]
    for points in islands:
        if cv2.contourArea(points)<100:continue
        x,y,w,h=cv2.boundingRect(points)
        pools.append({"centerXZ":[round(((x+w/2)/edge-.5)*width_m,3),round((.5-(y+h/2)/edge)*width_m,3)],
                      "visibleDiameterXZ":[round(v/edge*width_m,3) for v in (w,h)]})
    if not pools:raise ValueError("No rendered water pixels matched this fixture")
    return {"image":Path(screenshot).name,"stageWidthMeters":width_m,"cornersFromWindowTopLeft":corners.tolist(),
            "rectifiedExtentPixels":[edge,edge],"pools":sorted(pools,key=lambda p:p["centerXZ"][0])}


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("captures",nargs="+",type=Path)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--stage-width",type=float,default=24.)
    args=p.parse_args()
    data=[visible_water(path,args.stage_width) for path in args.captures]
    args.output.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps([case["pools"] for case in data],ensure_ascii=False))
