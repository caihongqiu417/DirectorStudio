"""A centered 192-pixel disc on both canvases. Measure saved categorical map cells in world metres."""
import json
from pathlib import Path
import sys
import numpy as np
from PIL import Image

folder=Path(__file__).resolve().parent
specs=[("横幅",1024,512),("竖幅",512,1024)]

def measurements():
    rows=[]
    for title,width,height in specs:
        project=next((folder/"作品").glob(title+"*.director.json"))
        path=folder/(title+".png")
        im=np.asarray(Image.open(path))
        src=(im==im[height//2,width//2]).all(axis=2)
        mapdata=json.loads(project.read_text("utf-8-sig"))["map"]
        n=mapdata["resolution"]
        cells=np.asarray(mapdata["referenceCells"]).reshape(n,n)
        center=cells[n//2,n//2]
        hit=cells==center
        assert cells[0,0]!=center and not hit[0,:].any() and not hit[-1,:].any()
        def extent(mask,axis,index):
            line=mask[index,:] if axis=="x" else mask[:,index]
            coords=np.flatnonzero(line)
            return int(coords[-1]-coords[0]+1)
        xs,zs=extent(src,"x",height//2),extent(src,"z",width//2)
        xc,zc=extent(hit,"x",n//2),extent(hit,"z",n//2)
        meters=mapdata["widthMeters"]/n
        rows.append(dict(input=path.name,project=project.name,originalPixels=[width,height],sourceDiameterPixels=[xs,zs],
            grid=[n,n],widthMeters=mapdata["widthMeters"],centerMapSurface=int(center),cornerMapSurface=int(cells[0,0]),
            cellMeters=meters,diameterCellsXZ=[xc,zc],diameterMetersXZ=[xc*meters,zc*meters],
            diameterRatioXZ=xc/zc))
    return rows

if __name__=="__main__":
    if "--inputs" in sys.argv:
        for title,w,h in specs:
            y,x=np.ogrid[:h,:w]
            mask=(x+.5-w/2)**2+(y+.5-h/2)**2<=96**2
            img=np.empty((h,w,3),np.uint8);img[:]=[176,166,95];img[mask]=[43,106,191]
            Image.fromarray(img).save(folder/(title+".png"))
    else:
        data=measurements()
        (folder/"metrics.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
        print(json.dumps(data,ensure_ascii=False))
