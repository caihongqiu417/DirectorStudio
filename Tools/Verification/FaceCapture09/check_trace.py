"""可选的正式离线电影重算；核对每帧路径追踪回执与编码内容，保留左右眼和开口的真实帧。"""
import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont


def verify(exe,out,render):
    folder=out/"开箱练习";film=folder/"镜前练习-光追.mp4";log=folder/"光追成片.log"
    if render:
        subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),"--trace-movie",
            str(folder/"FaceRecordingStudy.director"),str(film),"--samples","32","--bounces","4","--width","672","--height","448"],
            cwd=exe.parent,check=True,timeout=900)
    logger=log.read_text("utf8",errors="replace")
    renders=re.findall(r"PT_FRAME frame=(\d+).*?bounces=(\d+) samples=(\d+)",logger)
    assert [(int(f),int(b),int(s)) for f,b,s in renders]==[(f,4,32) for f in range(231)]
    capture=cv2.VideoCapture(str(film));fps=capture.get(cv2.CAP_PROP_FPS)
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",17)
    strip=Image.new("RGB",(1152,285),"#192128");draw=ImageDraw.Draw(strip)
    samples={};count=0
    while True:
        ok,raw=capture.read()
        if not ok:break
        assert raw.shape==(448,672,3)
        if count in (42,105,186):
            rgb=cv2.cvtColor(raw,cv2.COLOR_BGR2RGB)
            i=(42,105,186).index(count)
            skin=rgb[222:248,272:295]
            skin2=rgb[222:248,372:395]
            samples[count]=dict(imageLeftCheekMeanRGB8=skin.mean(axis=(0,1)).round(2).tolist(),imageRightCheekMeanRGB8=skin2.mean(axis=(0,1)).round(2).tolist(),
                                maxWhiteClipPercent=100*max(((a>=254).all(axis=2)).mean() for a in (skin,skin2)))
            im=Image.fromarray(rgb);im.save(folder/(f"光追-{count:03}.png"))
            strip.paste(im.resize((384,256)),(i*384,0))
            label=["演员右眼闭合","演员左眼闭合","演员开口"][i]
            draw.text((i*384+7,261),f"{count} 帧 · {label}",font=font,fill="white")
        count+=1
    capture.release()
    assert count==231 and fps==24 and len(samples)==3
    strip.save(folder/"光追三帧实拍.jpg",quality=94)
    sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
    report=dict(film=str(film),sha256=sha(film),checkedLogFrames=len(renders),decodedFrames=count,fps=fps,width=672,height=448,
                samplesPerPixel=32,bounces=4,renderer=re.search(r"Renderer:\s*([^\r\n]+)",logger).group(1),
                assemblySha256=sha(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),frames=samples)
    (folder/"光追成片复核.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")
    return report


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("player",type=Path);p.add_argument("out",type=Path)
    p.add_argument("--render",action="store_true");a=p.parse_args();verify(a.player.resolve(),a.out.resolve(),a.render)
