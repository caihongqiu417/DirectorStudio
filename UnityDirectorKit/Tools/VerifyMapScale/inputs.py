"""Generate original measured PNGs. Pixel coordinates refer to pixel centres and Y points down in PNG files."""
import argparse
import json
from pathlib import Path
from PIL import Image
import numpy as np

CASE_SPECS=[
    ("横幅圆池",1024,512,[(512,256)]),
    ("竖幅圆池",512,1024,[(256,512)]),
    ("错位双池",1024,512,[(256,384),(768,128)]),
]


def main(output):
    output.mkdir(parents=True,exist_ok=True)
    sources=[]
    for title,width,height,centers in CASE_SPECS:
        y,x=np.ogrid[:height,:width]
        pixels=np.empty((height,width,3),np.uint8)
        pixels[:]=(176,166,95)
        for cx,cy in centers:
            mask=(x+.5-cx)**2+(y+.5-cy)**2<=96**2
            pixels[mask]=(43,106,191)
            assert np.count_nonzero(mask[cy])==np.count_nonzero(mask[:,cx])==192
        path=output/(title+".png")
        Image.fromarray(pixels).save(path)
        sources.append({"file":path.name,"size":[width,height],"discDiameterPixels":192,"centresFromTopLeft":centers})
    (output/"inputs.json").write_text(json.dumps(sources,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("output",type=Path)
    main(p.parse_args().output)
