"""对真实 Sakurada VRM 的眼睛做同机位手动左右偏移。源模型由调用者提供。"""
import argparse, hashlib, json, shutil, subprocess
from pathlib import Path
import numpy as np
from PIL import Image
p=argparse.ArgumentParser(description=__doc__);p.add_argument("source",type=Path);p.add_argument("out",type=Path);p.add_argument("player",type=Path);a=p.parse_args()
folder=a.out.resolve();models=folder/"Models";models.mkdir(parents=True,exist_ok=True)
raw=a.source.read_bytes();sha=hashlib.sha256(raw).hexdigest();(models/(sha+".glb")).write_bytes(raw)
asset="castglb:"+sha
v=lambda x,y,z:dict(x=x,y=y,z=z)
actor=dict(id="guest",name="外部 Sakurada",asset=asset,position=v(0,0,0),yaw=0,path=[],actions=[],poses=[],face=[])
cast=dict(asset=asset,name="Sakurada",sourceName=a.source.name,scale=1,yaw=180,idle="(none)",walk="(none)",run="(none)",joints=[],faces=[])
scene=dict(version=1,title="外部骨眼 · 手动视线",fps=24,duration=1,canvasWidth=640,canvasHeight=540,
    actors=[actor],importedCast=[cast],props=[],stage=dict(set="Studio",weather="Clear",hour=13,intensity=.65),
    shots=[dict(id="face",name="眼平特写",start=0,target="",keys=[dict(frame=0,position=v(0,1.73,.56),aim=v(0,1.71,0),focal=54,focus=.49,aperture=22)])])
exe=a.player.resolve()
for mode,yaw in [("external-neutral",0),("external-left",-26),("external-right",26)]:
    actor["face"]=[dict(frame=0,eyesOnly=True,eyeYaw=yaw)]
    doc=folder/(mode+".director");doc.write_text(json.dumps(scene,ensure_ascii=False,indent=2),"utf8");movie=folder/(mode+".mp4")
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(folder/(mode+".log")),"--render",str(doc),str(movie),"--width","640","--height","540"],cwd=exe.parent,check=True)
    subprocess.run([shutil.which("ffmpeg"),"-loglevel","error","-y","-i",str(movie),"-frames:v","1",str(folder/(mode+".png"))],check=True)
left=np.asarray(Image.open(folder/"external-left.png")).astype(int)
right=np.asarray(Image.open(folder/"external-right.png")).astype(int)
difference=np.abs(left-right).mean(axis=2);count=int((difference>3).sum())
if count<20:raise RuntimeError(f"外部源两次手动视线改变面积过小，只有 {count} 像素。")
(folder/"external-result.json").write_text(json.dumps(dict(source=sha,changedRGBOver3=count,maximum=float(difference.max())),indent=2),"utf8")
print(count)
