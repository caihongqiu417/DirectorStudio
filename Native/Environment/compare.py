"""在 DirectorStudio 根目录运行。线性 RGB 测亮度；拼图统一用发行端显示曲线，不参加误差计算。"""
import json
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont

p=Path("Evidence/Environment/Sampling")
report=json.loads((p/"player.json").read_text(encoding="utf-8-sig"))
w,h=report["width"],report["height"]
def img(name):return np.fromfile(p/(name+".rgb32f"),"<f4").reshape(h,w,3).astype(float)
def luminance(x):return x@np.array([.2126,.7152,.0722])
def show(x):
    v=np.maximum(0,x)
    v=np.clip((v*(2.51*v+.03))/(v*(2.43*v+.59)+.14),0,1)
    v=np.where(v<=.0031308,12.92*v,1.055*v**(1/2.4)-.055)
    return Image.fromarray(np.uint8(np.round(255*v))[::-1])
base=img("cosine-16");new=img("map-16");ref=img("reference-2048")
a,b,c=map(luminance,(base,new,ref));oldhi=luminance(img("cosine-2048"))
ay=luminance(img("yaw-before"));by=luminance(img("yaw-after"))
yy,xx=np.indices((h,w))
filmX=(2*(xx+.5)/w-1)*.39
filmY=(2*(yy+.5)/h-1)*.24
# 分离两球。使用半径 0.60 m 的内部投影（真实球半径 0.675 m），轮廓抗锯齿不计入误差。
def inside(cx):
    dot=filmX*cx+4
    d2=1+filmX**2+filmY**2
    return dot**2/d2>cx**2+4**2-.60**2
results={}
for name,mask in (("diffuse",inside(-.78)),("roughMetal",inside(.78))):
    def stats(t):
        e=(t-c)[mask];return dict(mean=float(t[mask].mean()),rmse=float(np.sqrt(np.mean(e**2))),p99AbsError=float(np.quantile(abs(e),.99)))
    old=stats(a);newer=stats(b);reference=float(c[mask].mean())
    highDelta=float(abs(oldhi[mask].mean()-reference)/reference)
    assert newer["rmse"]<old["rmse"]*.5 and highDelta<.055 and abs(newer["mean"]-reference)<reference*.06
    results[name]=dict(pixels=int(mask.sum()),old16=old,map16=newer,reference2048Mean=reference,old2048Mean=float(oldhi[mask].mean()),
        highMeanRelativeDifference=highDelta,rmseReduction=1-newer["rmse"]/old["rmse"])
yawRMSE=float(np.sqrt(np.mean((ay-by)**2)));yawMean=float(abs(ay.mean()-by.mean())/ay.mean());assert yawMean<.025
report.update(results=results,shapes="two UV spheres, radius 0.675 m; text explains 0.60 m interior mask",width=w,height=h,bounces=2,exposure=1,
    frame=0,mapWidth=128,mapHeight=64,brightPixels=12,peakRGB=[150,115,85],yawDegrees=37,backgroundRGB=[.004]*3,
    independentSeeds={"low":331,"oldHigh":7591,"mapHigh":1817},shiftedMapYawRMSE=yawRMSE,shiftedMapMeanRelativeDifference=yawMean)
studio={}
sa,sb,sc=[luminance(img(n)) for n in ("studio-old-16","studio-map-16","studio-ref-2048")]
for name,mask in (("diffuse",inside(-.78)),("roughMetal",inside(.78))):
    oldR=float(np.sqrt(np.mean((sa[mask]-sc[mask])**2)));newR=float(np.sqrt(np.mean((sb[mask]-sc[mask])**2)))
    studio[name]=dict(old16RMSE=oldR,map16RMSE=newR,referenceMean=float(sc[mask].mean()),old16Mean=float(sa[mask].mean()),map16Mean=float(sb[mask].mean()),rmseReduction=1-newR/oldR)
report["bundled2048x1024Softboxes"]=studio
print("bundled",studio)
(p/"comparison.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
scale=3;padding=18;thumbw=w*scale;thumbh=h*scale
can=Image.new("RGB",(padding*4+thumbw*3,thumbh+108),(24,26,29));d=ImageDraw.Draw(can)
font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",18);small=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",14)
d.text((padding,11),"同一张窄灯带 HDRI  ·  固定曝光  ·  线性 RGB 对照",font=font,fill="white")
for i,(im,label) in enumerate(zip((base,new,ref),("原余弦 + BSDF  ·  16 spp","环境图 + BSDF  ·  16 spp","独立参考图  ·  2048 spp"))):
    x=padding+(padding+thumbw)*i;can.paste(show(im).resize((thumbw,thumbh),Image.Resampling.NEAREST),(x,48));d.text((x,thumbh+56),label,font=font,fill="white")
d.text((padding,thumbh+84),"两球依次为漫反射材质、粗糙金属。三幅图均来自 Windows Player 的光追积累，关闭去噪。",font=small,fill=(181,188,196))
can.save(p/"相同采样与高采样参考.png")
print(json.dumps(report["results"],ensure_ascii=False,indent=2));print("yaw",yawRMSE,yawMean)
