"""Render the whole rehearsal with the stock Player and retain selected frames straight from its H.264 movie."""
import argparse
import copy
import json
import math
import os
from pathlib import Path
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from make_study import ROOT, TITLE
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"Mocap"))
from player_import import digest, read, write

def render(exe,source,movie,width):
    info=subprocess.STARTUPINFO()
    info.dwFlags|=subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow=0
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(movie.with_suffix(".log")),
                    "--render",str(source),str(movie),"--width",str(width)],startupinfo=info,check=True,timeout=180)
    cap=cv2.VideoCapture(str(movie))
    actual=(round(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),round(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
            cap.get(cv2.CAP_PROP_FPS),round(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    assert actual==(width,width*9//16,24,144),actual
    return cap

def frame(cap,f):
    cap.set(cv2.CAP_PROP_POS_FRAMES,f)
    ok,pic=cap.read()
    assert ok,f
    return Image.fromarray(cv2.cvtColor(pic,cv2.COLOR_BGR2RGB))

def sheet(cap,dest,frames,labels,cols,width=480):
    h=width*9//16
    im=Image.new("RGB",(cols*width,(h+36)*((len(frames)+cols-1)//cols)),(24,27,30))
    draw=ImageDraw.Draw(im)
    font=ImageFont.truetype(os.path.join(os.environ["WINDIR"],"Fonts/msyh.ttc"),18)
    for n,(f,label) in enumerate(zip(frames,labels)):
        x=n%cols*width;y=n//cols*(h+36)
        im.paste(frame(cap,f).resize((width,h),Image.Resampling.LANCZOS),(x,y))
        draw.text((x+12,y+h+4),f"{f:03d} f   {label}",font=font,fill=(228,229,226))
    im.save(dest,quality=92,subsampling=0)

def run(exe,source,out,baseline=False):
    out.mkdir(parents=True,exist_ok=True)
    movie=out/("09定景.mp4" if baseline else "渡口回望·原速.mp4")
    cap=render(exe,source,movie,768 if baseline else 1280)
    labels=(["双人定景","递出者近景","接收者近景","交接插镜","胸前构图","接收者近景，前段","接收者近景，后段","递出者反打"]
            if baseline else ["双人空间","递出者的示意","接收者跟视","交接瞬间","接回胸前","仍看罗盘","抬眼回望","对手的反应"])
    sheet(cap,out/("09选角与镜位.jpg" if baseline else "七镜评片.jpg"),[7,20,50,63,85,100,122,135],labels,2,448)
    if baseline:
        cap.release()
        return
    same=out/"正式片格";same.mkdir(exist_ok=True)
    for f,label in [(7,"双人"),(20,"递出者"),(39,"先动眼"),(51,"头跟上"),(63,"交接"),(85,"胸前端详"),
                    (99,"低头"),(106,"切换中"),(122,"抬眼回望"),(135,"反打")]:
        frame(cap,f).save(same/(f"{f:03d}-{label}.png"))
    sheet(cap,out/"守渡人同机位回望.jpg",[99,108,122],["尚在看盘","眼睛已先行","头转回旅人"],3,384)
    film=read(source)
    empty=copy.deepcopy(film)
    for actor in empty["actors"]:actor["gaze"]=[]
    neutral=source.with_name("同一工程空视线轨.director");write(neutral,empty)
    no=render(exe,neutral,out/"同镜空视线对照.mp4",1280)
    delta={}
    for f in [20,51,63,85,99,122,135]:
        off=np.asarray(frame(no,f),dtype=np.int16)
        on=np.asarray(frame(cap,f),dtype=np.int16)
        delta[str(f)]={"wholeFramePixelsDifferenceGt16":int((np.max(np.abs(on-off),axis=2)>16).sum())}
    cap.release();no.release()
    mi=json.loads(subprocess.check_output(["ffprobe","-v","error","-show_streams","-of","json",str(movie)],encoding="utf8"))
    original=read(source)
    a,b=original["actors"][0]["position"],original["actors"][1]["position"]
    line=[]
    for s in original["shots"]:
        p=s["keys"][0]["position"]
        cross=(b["x"]-a["x"])*(p["z"]-a["z"])-(b["z"]-a["z"])*(p["x"]-a["x"])
        line.append({"first":s["start"],"name":s["name"],"cameraSignedDistanceFromAxisMeters":
                     round(cross/math.hypot(b["x"]-a["x"],b["z"]-a["z"]),4)})
    write(out/"电影与正反打.json",dict(player=str(exe),assemblySha256=digest(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),
        movieSha256=digest(movie),metadata=mi["streams"][0],frameDifferencesVersusNoGazeTrack=delta,cameraLine=line))

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("player",type=Path)
    parser.add_argument("--director",type=Path,default=ROOT/f"Evidence/Eyeline10/作者工程/{TITLE}.director")
    parser.add_argument("--out",type=Path,default=ROOT/"Evidence/Eyeline10")
    parser.add_argument("--baseline",action="store_true")
    args=parser.parse_args()
    run(args.player.resolve(),args.director.resolve(),args.out.resolve(),args.baseline)
