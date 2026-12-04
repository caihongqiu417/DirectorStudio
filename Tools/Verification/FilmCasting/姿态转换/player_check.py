"""从 GLB 的真实形态名建立可编辑工程，用正式客户端重新载入并拍摄四种权重组合。"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import uuid

import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont


def vector(x,y,z):return dict(x=x,y=y,z=z)
def save(file,value):file.write_text(json.dumps(value,ensure_ascii=False,indent=2),"utf8")


def verify(glb,recipe,output,exe):
    output.mkdir(parents=True,exist_ok=True)
    spec=json.loads(recipe.read_text("utf8"));b=glb.read_bytes();g=json.loads(b[20:20+struct.unpack_from("<I",b,12)[0]])
    targets=[p["name"] for p in spec["poses"]]
    assert {k for m in g["meshes"] for k in m.get("extras",{}).get("targetNames",[])}==set(targets)
    h=hashlib.sha256(b).hexdigest();models=output/"Models";models.mkdir(exist_ok=True)
    shutil.copyfile(glb,models/(h+".glb"))
    project_id=uuid.uuid5(uuid.NAMESPACE_URL,"bake-pose-check/"+h).hex;actor="castglb:"+h
    facial=[dict(frame=f,sourceShapes=[dict(name=t,weight=w) for t,w in zip(targets,pair)]) for f,pair in (
        (0,(0,0)),(12,(1,0)),(24,(0,1)),(36,(1,1)),(48,(0,0)))]
    shot=spec["camera"]
    doc=dict(version=1,title=spec["title"],fps=24,duration=49,canvasWidth=672,canvasHeight=448,
             importedCast=[dict(asset=actor,name=spec["title"],sourceName=glb.name,scale=1,yaw=0)],
             actors=[dict(id=project_id,asset=actor,name=spec["title"],position=vector(0,0,0),yaw=0,face=facial)],
             shots=[dict(id="camera-"+project_id,name="固定对照",start=0,keys=[dict(frame=0,
                 position=vector(*shot["position"]),aim=vector(*shot["aim"]),focal=shot["focal"],aperture=15,focus=shot["focus"])])],
             stage=dict(set="Studio",weather="Clear",intensity=.6,hour=14),
             lamps=[dict(id="soft-key",name="左前主光",position=vector(-.65,shot["aim"][1]+.6,1),intensity=1.7,radius=.28,range=4,enabled=True,
                        color=dict(r=1,g=.94,b=.88,a=1)),
                    dict(id="fill",name="右前填光",position=vector(.6,shot["aim"][1]+.1,1),intensity=.7,radius=.22,range=4,enabled=True,
                        color=dict(r=.80,g=.87,b=1,a=1))],
             publication=dict(credits=spec["credit"],description=spec.get("notice","独立编辑两条 GLB 形态键。"),
                              notes=[dict(name="原作、许可与本次改动",text=spec["credit"]+"\n\n"+spec.get("notice",""))]))
    file=output/"独立与组合.director";video=output/"正式客户端.mp4";save(file,doc)
    log=output/"正式电影.log"
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),"--render",str(file),str(video),
                    "--width","672","--height","448"],cwd=exe.parent,check=True,timeout=180)
    cap=cv2.VideoCapture(str(video));images=[]
    while True:
        ok,pic=cap.read()
        if not ok:break
        images.append(cv2.cvtColor(pic,cv2.COLOR_BGR2RGB))
    cap.release();assert len(images)==49
    result=dict(glbSha=h,assemblySha=hashlib.sha256((exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll").read_bytes()).hexdigest(),
                frames=len(images),shapeNames=targets,modelHasSkin=bool(g.get("skins")),modelHasAnimation=bool(g.get("animations")),diffPixelsOver16={})
    def count(a,b):return int((np.max(np.abs(images[a].astype(np.int16)-images[b]),axis=2)>16).sum())
    for a,b1 in [(0,12),(0,24),(0,36),(12,36),(24,36),(0,48)]:result["diffPixelsOver16"][f"{a}-{b1}"]=count(a,b1)
    assert min(result["diffPixelsOver16"][n] for n in ("0-12","0-24","12-36","24-36"))>50,result
    sheet=Image.new("RGB",(840,616),"#192329");draw=ImageDraw.Draw(sheet)
    font=ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts/msyh.ttc"),17)
    for i,(f,label) in enumerate([(0,"中立 0 / 0"),(12,targets[0]+"   1 / 0"),(24,targets[1]+"   0 / 1"),(36,"两形态同时   1 / 1")]):
        image=Image.fromarray(images[f]);image.save(output/(str(f)+".png"))
        x=i%2*420;y=i//2*308;sheet.paste(image.resize((420,280)),(x,y));draw.text((x+6,y+283),label,font=font,fill="white")
    sheet.save(output/"四种权重实拍.jpg",quality=95);save(output/"成片核验.json",result)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("glb",type=Path);p.add_argument("recipe",type=Path)
    p.add_argument("output",type=Path);p.add_argument("exe",type=Path)
    a=p.parse_args();verify(a.glb.resolve(),a.recipe.resolve(),a.output.resolve(),a.exe.resolve())
