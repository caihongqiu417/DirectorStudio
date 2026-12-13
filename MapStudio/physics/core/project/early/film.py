"""Same shot and timebase for the two measured versions."""
from experiment import local,load,folder,sys
from functools import lru_cache
import subprocess
import numpy as np
from PIL import Image,ImageFont,ImageDraw

views=local(sys.argv[1])
inputs=load(views/"input.json")
motion=local(inputs["motion"])
measure=local(inputs["audit"])
out=folder("film")
print(out,flush=True)
white,muted,ok,red="#f2f6fd","#a9bfd5","#69e1c5","#ff7a79"


@lru_cache
def font(size):
    return ImageFont.truetype("C:/Windows/Fonts/msyh"+("bd" if size>=20 else "")+".ttc",size)


def overlay(panel,pose,s):
    guide=Image.new("RGBA",panel.size)
    draw=ImageDraw.Draw(guide)
    def screen(x,y,z):
        return (240-s*x*155,138-(.90*(y-.77)+s*.44*(z+.05))/np.hypot(.44,.9)*155)
    for actor,col in zip(pose["actors"],((243,169,111,194),(84,210,193,194))):
        points={k:screen(*p) for k,p in actor["joints"].items()}
        def line(keys,width):
            draw.line([points[k] for k in keys if k in points],fill=col,width=width,joint="curve")
        line(["Pelvis","Spine","Chest","Neck","Head"],6)
        for side in ("Right","Left"):
            line(["Chest"]+[side+n for n in ("Shoulder","UpperArm","Forearm","Hand")],4)
            line(["Pelvis"]+[side+n for n in ("Thigh","Shin","Foot","Toes")],5)
        x,y=points["Head"]
        draw.ellipse((x-10,y-13,x+10,y+10),fill=col)
    bg=np.all(np.asarray(panel)<=[30,42,58],axis=-1)
    return Image.composite(Image.alpha_composite(panel.convert("RGBA"),guide).convert("RGB"),panel,Image.fromarray(bg))


def frames(reverse,slow):
    withdraw=inputs.get("withdraw",False)
    for index,title in enumerate(("罗盘","青釉杯")):
        path=measure/(("early" if withdraw else "")+f"{index}.json")
        if withdraw and not path.exists():continue
        analysis=load(path)
        meta={}
        gaps={}
        for mode in ("before","after"):
            label=f"{index}-{mode}"
            if withdraw:
                gaps[mode]=load(views/(label+".gaps.json"))
                analysis[mode]=dict(frames=analysis[mode])
            meta[mode]=(load(motion/(label+".json"))["frames"],load(views/(label+".markers.json")))
        original=analysis["before"]["frames"]
        def count_of(row):
            return sum(row["handPairs"].values()) if withdraw else row["pairs"]
        hits=[i for i,row in enumerate(original) if count_of(row)]
        for t,base in enumerate(original):
            if slow and not any(abs(t-k)<=3 for k in hits):continue
            pic=Image.new("RGB",(1024,820),"#0a1421")
            pen=ImageDraw.Draw(pic)
            def txt(x,y,label,color=white,size=17):
                pen.text((x,y),label,font=font(size),fill=color,anchor="lt")
            txt(20,17,title+("   /   收手检查" if withdraw else "   /   握持检查"),white,25)
            txt(326,21,"反向机位" if reverse else "正向机位",muted)
            txt(555,20,("半速  0.5×" if slow else "原速  1×")+"      24 fps",muted,19)
            txt(857,19,f"F {t:02d} / 51",ok,21)
            focus=min(hits,key=lambda k:abs(t-k))
            who=analysis["hand"] if withdraw else next(k for k,v in original[focus]["skin"].items() if v["pairs"])
            giver=who.split(".")[0]==base["row"]["hands"][0]["actor"]
            for col,mode in enumerate(("before","after")):
                x=20+504*col
                row=analysis[mode]["frames"][t]
                skeleton,markers=meta[mode]
                count=count_of(row)
                titles=("仅调整握持","加接收手避让") if withdraw else ("原落空副本","按表面调整手腕")
                txt(x,61,titles[col],white if not col else ok,21)
                txt(x+283,62,"手与手" if withdraw else "手与道具",muted)
                txt(x+375,61,f"{count} 对",red if count else ok,21)
                size=480*276*3
                with (views/f"{index}-{mode}.rgb").open("rb") as file:
                    file.seek((4*t+2*reverse)*size)
                    fixed,near=[Image.frombytes("RGB",(480,276),file.read(size)) for _ in range(2)]
                s=-1 if reverse else 1
                pic.paste(overlay(fixed,skeleton[t],s),(x,96))
                pic.paste(near,(x,382))
                if str(t) in markers:
                    p=np.array(markers[str(t)])-list(base["row"]["position"].values())
                    d=np.array([s*.96,.22,-s*.27]);d/=np.linalg.norm(d)
                    r=np.cross(d,[0.,1.,0.]);r/=np.linalg.norm(r)
                    u=np.cross(r,d)
                    for i,j in zip(240+780*p@r,138-780*p@u):
                        if 2<=i<=477 and 2<=j<=273:
                            pen.ellipse((x+i-2,382+j-2,x+i+2,382+j+2),fill="#ff3456")
                gap=gaps[mode][str(t)] if withdraw else row["skin"][who]["gapMm"]
                pad=row["give" if giver else "take"]
                txt(x,680,"递出方右手" if giver else "接收方左手",white,18)
                txt(x+142,680,"两手间隙" if withdraw else "表面间隙",muted)
                txt(x+232,679,((">10" if withdraw else ">20") if gap is None else f"{gap:.2f}")+" mm",ok,20)
                txt(x,719,f"掌垫到握点   {pad:.2f} mm",muted)
                txt(x+286,719,("手与道具   "+str(row["pairs"]) if withdraw else "两手间相交   "+str(sum(row["handPairs"].values())))+" 对",muted)
            txt(20,766,"上排为实际骨架和手部表面，下排跟随原道具。红点标识相交手部三角面的投影，网格每格 5 厘米。",muted,16)
            for n in range(len(original)):
                a=20+19*n
                pen.rectangle((a,799,a+15,804),fill=white if n==t else red if n in hits else "#458980" if n<t else "#283a51")
            if not slow and t in (min(hits),max(hits),max(hits,key=lambda n:count_of(original[n]))):
                pic.save(out/f"{index}-view{int(reverse)}-F{t}.png")
            yield pic
            if slow:yield pic


for reverse,slow,name in ((False,False,"front"),(True,False,"back"),(False,True,"slow")):
    cmd=["ffmpeg","-loglevel","error","-nostdin","-filter_threads","1","-threads","1","-f","rawvideo",
         "-pix_fmt","rgb24","-s","1024x820","-r","24","-i","-","-c:v","libx264","-preset","veryfast",
         "-threads","1","-crf","16","-pix_fmt","yuv420p","-movflags","+faststart",str(out/(name+".mp4"))]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as p:
        for pic in frames(reverse,slow):
            p.stdin.write(pic.tobytes())
        p.stdin.close()
        assert p.wait()==0
