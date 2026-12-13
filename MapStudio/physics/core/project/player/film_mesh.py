"""Encode synchronized 24 fps comparison, reverse view and a half-speed release loop."""
from functools import lru_cache
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from PIL import Image, ImageDraw, ImageFont
from run import OUT

views=Path(sys.argv[1]).resolve()
assert views.parent.parent==OUT and views.name.startswith("views-")
data=json.loads((views.parent/"geometry.json").read_text("utf8"))
dest=Path(tempfile.mkdtemp(prefix="review-",dir=views.parent))
print(dest,flush=True)
os.environ.update(TEMP=str(dest),TMP=str(dest),MAP_DIST=str(dest))
white,dim,amber,teal,red="#f0f4fc","#aabbd1","#ffc38a","#7be3ca","#ff8b89"
variants=("author","direct","soft")
titles=("原片  ·  接住","换位落空  ·  直接松手","换位落空  ·  缓出 6 帧")
w,h=1520,920


@lru_cache
def scene(key):
    i,mode=key.split("-")
    index=sys.argv.index("--rig")
    base=Path(sys.argv[index+(2 if mode=="direct" else 1)])
    tag=dict(author="original",soft="approved",direct="direct")[mode]
    frames=json.loads((base/(i+"."+tag+".json")).read_text("utf8"))["frames"]
    recorded=json.loads((views.parent/(key+".json")).read_text("utf8"))["forward"]
    for rig,raw in zip(frames,recorded,strict=True):
        for hand in raw["hands"]:
            actor=next(a for a in rig["actors"] if a["id"]==hand["actor"])
            pt=hand["wrist"]
            assert actor["joints"][hand["hand"]+"Hand"]==[-pt["x"],pt["y"],pt["z"]]
    return frames


def bodies(panel,key,t,reverse):
    if "--rig" not in sys.argv:
        return panel
    import math
    import numpy as np
    sign=-1 if reverse else 1
    overlay=Image.new("RGBA",(960,552))
    grid=ImageDraw.Draw(overlay)
    def screen(point):
        x,y,z=point
        return (480-sign*x*310,276-(.9*(y-.77)+sign*.44*(z+.05))/math.hypot(.44,.90)*310)
    for actor,col in zip(scene(key)[t]["actors"],((242,165,112),(75,197,184)),strict=True):
        pts={k:screen(v) for k,v in actor["joints"].items()}
        def stroke(keys,width,alpha):
            path=[pts[k] for k in keys if k in pts]
            if len(path)>1:
                grid.line(path,fill=col+(alpha,),width=width,joint="curve")
            for x,y in path[:-1]:
                r=width*.75
                grid.ellipse((x-r,y-r,x+r,y+r),fill=col+(min(255,alpha+40),))
        stroke(["Pelvis","Spine","Chest","Neck","Head"],12,120)
        for side in ("Left","Right"):
            stroke(["Chest"]+[side+k for k in ("Shoulder","UpperArm","Forearm","Hand")],8,175)
            stroke(["Pelvis"]+[side+k for k in ("Thigh","Shin","Foot","Toes")],10,160)
        x,y=pts["Head"]
        grid.ellipse((x-20,y-26,x+20,y+20),fill=col+(92,),outline=col+(210,),width=3)
    # Keep all surface pixels in front of the schematic pose guide.
    pixels=np.asarray(panel)
    bg=(pixels[:,:,0]<=30)&(pixels[:,:,1]<=42)&(pixels[:,:,2]<=58)
    guided=Image.alpha_composite(panel.convert("RGBA"),overlay.resize((480,276),Image.Resampling.LANCZOS)).convert("RGB")
    return Image.composite(guided,panel,Image.fromarray(bg))


@lru_cache
def font(size,bold):
    return ImageFont.truetype("C:/Windows/Fonts/msyh"+("bd" if bold else "")+".ttc",size)


def image(index,t,reverse,slow=False):
    canvas=Image.new("RGB",(w,h),"#0c1522")
    d=ImageDraw.Draw(canvas)
    def label(x,y,s,color=white,size=20,bold=False):
        d.text((x,y),s,fill=color,font=font(size,bold),anchor="lt")
    label(20,18,("罗盘","青釉杯")[index]+"    /    松手与落地",white,28,True)
    label(405,24,"橙色为递出者",amber,19)
    label(568,24,"绿色为接收者",teal,19)
    label(760,24,"反向机位" if reverse else "正向机位",dim,19)
    label(1110,21,("半速   0.5×" if slow else "原速   1×")+"      24 fps",dim,20)
    label(1350,20,f"F {t:02d}  /  51",teal if t>=36 else white,24,True)
    for j,mode in enumerate(variants):
        key=f"{index}-{mode}"
        x=20+500*j
        row=data[key][t]
        d.rounded_rectangle((x,66,x+479,843),radius=9,fill="#142134")
        owner="已离手" if not row["owner"] else "递出方持有" if row["owner"]==row["hands"][0]["actor"] else "接收方持有"
        label(x+12,81,titles[j],teal if j==2 else white,21,True)
        label(x+362,84,owner,dim,17)
        with (views/(key+".rgb")).open("rb") as f:
            n=480*276*3
            f.seek((4*t+2*reverse)*n)
            canvas.paste(bodies(Image.frombytes("RGB",(480,276),f.read(n)),key,t,reverse),(x,115))
            canvas.paste(Image.frombytes("RGB",(480,276),f.read(n)),(x,402))
        d.line([(x,395),(x+480,395)],fill="#2f4056",width=2)
        label(x+10,124,"固定全景",dim,15)
        label(x+10,413,"递出手近景",dim,15)
        gap=row["hands"][0]["gapMm"]
        count=row["allPairs"]
        label(x+12,694,"四手与道具相交",dim,17)
        label(x+12,722,f"{count} 对",red if count else teal,24,True)
        label(x+195,694,"递出手表面间隙",dim,17)
        label(x+195,722,("> 20" if gap is None else f"{gap:.2f}")+" mm",white,23,True)
        d.line([(x+12,760),(x+466,760)],fill="#2c4259")
        step=next((v for k,v in (row["steps"] or {}).items() if k==row["hands"][0]["actor"]+"."+row["hands"][0]["side"]),None)
        for n,(name,value) in enumerate((("掌心移动",f"{step['palmMm']:.2f} mm" if step else "—"),
                ("腕部相对转角",f"{step['relativeDeg']:.2f}°" if step else "—"),
                ("掌垫到握点",f"{row['giverPadMm']:.2f} mm"))):
            label(x+12+154*n,775,name,dim,16)
            label(x+12+154*n,802,value,white,19,True)
    label(20,860,"Unity 蒙皮与道具网格   /   CPU 重绘   ·   近景每格 5 厘米   ·   相交按三角面配对计数，不能表示穿入深度",dim,17)
    label(1210,860,"F36  松手     F48  落地",teal,19,True)
    for i in range(52):
        x=20+i*28.5
        d.rounded_rectangle((x,897,x+24,903),radius=2,fill=white if i==t else amber if i in (36,48) else "#398f85" if i<t else "#25354c")
    return canvas


def stream(name,reverse,slow=False):
    args=["ffmpeg","-nostdin","-loglevel","error","-threads","1","-filter_threads","1",
          "-f","rawvideo","-s",f"{w}x{h}","-r","24","-pix_fmt","rgb24","-i","-","-an",
          "-c:v","libx264","-preset","veryfast","-crf","16","-pix_fmt","yuv420p","-threads","1",
          "-movflags","+faststart",str(dest/(name+".mp4"))]
    with subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as p:
        for i in (0,1):
            for t in (range(31,44) if slow else range(52)):
                frame=image(i,t,reverse,slow)
                if t in (35,36,37) and not slow:
                    frame.save(dest/f"{i}-{name}-F{t}.png")
                payload=frame.tobytes()
                p.stdin.write(payload)
                if slow:
                    p.stdin.write(payload)
        p.stdin.close()
        assert p.wait()==0


if "--still" in sys.argv:
    for i in (0,1):
        for reverse in (0,1):
            image(i,36,reverse).save(dest/f"{i}-{reverse}.png")
else:
    stream("front",False)
    stream("back",True)
    stream("release-half",False,True)
