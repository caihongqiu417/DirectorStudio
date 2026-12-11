"""Compare identical output time/camera at 1, 8, and 64 spp and the older 64 spp motion-blur regression."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ["one","eight","sixtyfour","before","out"]:
        parser.add_argument("--"+key,required=True,type=Path)
    arg=parser.parse_args()
    def pixels(path):
        with Image.open(path) as file:
            image=file.convert("RGB")
            return np.asarray(image,dtype=np.float32),np.asarray(image.filter(ImageFilter.GaussianBlur(2)),dtype=np.float32)
    ref,ref_low=pixels(arg.sixtyfour)
    values={}
    for name,path in [("1",arg.one),("8",arg.eight),("64",arg.sixtyfour),("before64",arg.before)]:
        full,low=pixels(path)
        diff=np.abs(full-ref)
        roi=(slice(100,450),slice(290,650))
        # A short horizontal scan across the upper rim of the left actor's dark helmet, against the sky.
        scan=np.linalg.norm(low[125,320:405]-low[125,319:404],axis=1)
        values[name]=dict(meanRGBError=float(diff.mean()),meanActorRegionError=float(diff[roi].mean()),
                          meanActorRegionErrorAfterGaussian2px=float(np.abs(low-ref_low)[roi].mean()),
                          peakHelmetEdgeX=int(np.argmax(scan)+320),peakHelmetEdgeGradient=float(scan.max()))
    result=dict(frame=101,fps=24,width=960,height=540,actorRegionXYWH=[290,100,360,350],
                helmetScanlineY=125,helmetScanlineX=[320,404],relativeTo="fixed-64",results=values)
    arg.out.write_text(json.dumps(result,indent=2),encoding="utf-8")
