"""从正式输出电影比较同机位左右眼。输入角色朝向摄影机，画面左眼区对应演员自己的右眼。"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont


def frame(file,n):
    video=cv2.VideoCapture(str(file));video.set(cv2.CAP_PROP_POS_FRAMES,n)
    ok,data=video.read();video.release()
    if not ok:raise ValueError(f"取不到第 {n} 帧 {file}")
    return cv2.cvtColor(data,cv2.COLOR_BGR2RGB)


def eyes(before,after):
    d=np.abs(before.astype(np.int16)-after)
    def area(x0,x1):
        tile=d[159:209,x0:x1]
        return dict(meanRgb8=float(tile.mean()),pixelsOver15=int((tile.max(axis=2)>15).sum()))
    return dict(actorRight=area(227,309),actorLeft=area(360,432))


def analyze(out):
    results={};strip=Image.new("RGB",(1008,750),"#182228");ink=ImageDraw.Draw(strip)
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",16)
    for ri,(case,name,fr) in enumerate([("眼与嘴-练习","Shino",(42,105,186)),("眼与嘴-换演员","Sakurada",(56,135,237))]):
        results[name]={}
        directory=out/case
        for i,f in enumerate(fr):
            orig=frame(directory/"同机位空轨.mp4",f);now=frame(directory/"实录.mp4",f)
            scores=eyes(orig,now);results[name][f]=scores
            right=scores["actorRight"]["pixelsOver15"];left=scores["actorLeft"]["pixelsOver15"]
            if i==0:assert right>8*left and right>1000
            if i==1:assert left>8*right and left>1000
            if ri==0:
                strip.paste(Image.fromarray(orig).resize((336,224)),(i*336,0))
                ink.text((i*336+6,225),f"空轨 · Shino · {f} 帧",font=font,fill="white")
            strip.paste(Image.fromarray(now).resize((336,224)),(i*336,(ri+1)*250))
            ink.text((i*336+6,(ri+1)*250+225),f"{name} · {f} 帧",font=font,fill="white")
    strip.save(out/"真人动捕-两位演员同帧实拍.jpg",quality=94)
    report=dict(note="672×448 RGB8 电影，同一角色同一帧对空轨，相同画面坐标。两角色的对照帧按源时码重采样。",regions=dict(actorRight=[227,159,309,209],actorLeft=[360,159,432,209]),actors=results)
    (out/"左右眼成片像素.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("out",type=Path);analyze(p.parse_args().out.resolve())
