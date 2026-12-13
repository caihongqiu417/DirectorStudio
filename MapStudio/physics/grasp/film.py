"""CPU-only review of cached viewport frames, independent of engine/GPU state."""
from pathlib import Path
from functools import lru_cache
import json
import os
import subprocess
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(os.environ["MAP_DIST"])
INK, DIM, A, B, WARN = "#ecf0f6", "#a8b4c9", "#f5b573", "#5cd4c6", "#ff7a7a"
FF = ["ffmpeg","-nostdin","-loglevel","error","-threads","1","-filter_threads","1"]


@lru_cache
def font(size, bold=False):
    return ImageFont.truetype("C:/Windows/Fonts/msyh"+("bd" if bold else "")+".ttc",size)


def text(draw, xy, label, color=INK, size=21, bold=False):
    draw.text(xy,str(label),fill=color,font=font(size,bold),anchor="lt")


def load(name):
    return json.loads((OUT/(name+".json")).read_text("utf8"))


def frames(clip):
    path = ROOT/"Evidence/PropRecast"/clip
    # Decode unchanged input to 640 x 360 pixels on a single CPU thread.
    command = FF+["-i",str(path),"-vf","scale=640:360","-pix_fmt","rgb24","-f","rawvideo","-threads","1","-"]
    data = subprocess.check_output(command)
    size = 640*360*3
    assert len(data) == 52*size
    return [Image.frombytes("RGB",(640,360), data[i:i+size]) for i in range(0,len(data),size)]


def encode(name, seq):
    cmd = FF+["-y","-f","rawvideo","-s","1280x720","-r","24","-pix_fmt","rgb24","-i","-",
              "-c:v","libx264","-preset","veryfast","-crf","18","-pix_fmt","yuv420p","-threads","1",
              "-movflags","+faststart",str(OUT/name)]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as proc:
        for image in seq:
            proc.stdin.write(image.tobytes())
        proc.stdin.close()
        assert proc.wait()==0


def timeline(d,y,title,sequence,tick):
    row = sequence[tick]
    text(d,(32,y),title,DIM,19)
    status = "待确认" if row["owner"] is None else row["owner"]+(" + 共持" if row["support"] else "")
    text(d,(205,y),status,INK,18,True)
    for i,s in enumerate(sequence):
        x=356+i*10
        c={"Einar":A,"Sintel":B,None:"#3f4959"}[s["owner"]]
        d.rectangle([x,y+2,x+8,y+18],fill=c)
        if s["support"]:
            d.rectangle([x,y+12,x+8,y+18],fill=B)
        if i==tick:
            d.rectangle([x-1,y-2,x+9,y+22],outline="white",width=2)


def mm(x):
    return "—" if x is None else f"{x*1000:.1f}"


def draw(take,auto,edited,old,front,back,i,gaps,slow=False):
    im=Image.new("RGB",(1280,720),"#101722")
    d=ImageDraw.Draw(im)
    text(d,(30,18),"递物   /   "+take["name"],INK,28,True)
    text(d,(360,24),"原片全身与反打    ·    下方为识别回读，画面沿用片场存档",DIM,18)
    text(d,(968,22),f"F {i:02d} / 51     24 fps     "+("0.5×" if slow else "1×"),B,20,True)
    im.paste(front,(0,66))
    im.paste(back,(640,66))
    d.line([(640,66),(640,426)],"#101722",2)
    timeline(d,454,"自动判断",auto,i)
    timeline(d,496,"加递出意图",edited,i)
    text(d,(32,555),"道具目标偏差   /   mm",DIM,18)
    text(d,(32,594),"固定掌心    "+mm(old[i]["error"]),A,19,True)
    text(d,(32,629),"跟随掌面    "+mm(edited[i]["error"]),B,19,True)
    for j in [0,10,20,30]:
        d.line([(356,652-j*3),(874,652-j*3)],fill="#293445")
        text(d,(310,643-j*3),j,DIM,14)
    for seq,color in [(old,A),(edited,B)]:
        pts=[(360+t*10,652-s["error"]*3000) for t,s in enumerate(seq) if s["error"] is not None]
        d.line(pts,color,3)
    d.line([(360+10*i,551),(360+10*i,661)],fill=INK)
    d.line([(904,445),(904,666)],fill="#293445")
    metrics=take["rows"][i]["check"]
    text(d,(936,452),"掌部到握点   /   mm",DIM,18)
    for j,(k,title,grip,color) in enumerate([(0,"Einar   右","offer",A),(3,"Sintel  左","receive",B)]):
        gap=metrics["materials"][k][grip]["padMm"]
        text(d,(936,486+36*j),title,color,20,True)
        text(d,(1128,486+36*j),f"{gap:.2f}",INK,20)
    count=metrics["hands"]["trianglePairs"]
    text(d,(936,578),"双手间隙   /   mm",DIM,18)
    label=f"{gaps[i]:.2f}" if i in gaps else "—"
    text(d,(1128,578),label,INK,20)
    text(d,(936,619),"相交三角面   /   对",DIM,18)
    text(d,(1128,616),count,WARN if count else INK,24,True)
    text(d,(32,681),"灰色为观察期    ·    间隙复算区间为 F17–32    ·    相交三角面的数量不能表示穿透深度",DIM,16)
    return im


def main():
    baseline,auto,edited,old=map(load,["baseline","original.frames","edited.frames","centroid.frames"])
    clearance=load("clearance")
    slow=[]
    def run():
        for j,take in enumerate(baseline):
            front=frames(take["name"]+"-全身.mp4")
            back=frames(take["name"]+"-反打.mp4")
            for i in range(len(front)):
                gaps={m["frame"]:m["minimumMm"] for m in clearance[take["name"]]}
                args=(take,auto[j]["frames"],edited[j]["frames"],old[j]["frames"],front[i],back[i],i,gaps)
                img=draw(*args)
                if i in [20,24,29,30,31,32]:
                    img.save(OUT/(f"take-{j}-F{i}.png"))
                if 17<=i<=35:
                    slow.append(draw(*args,slow=True))
                yield img
    encode("review-24fps.mp4",run())
    encode("contact-half.mp4",(image for _ in range(2) for image in slow for _ in range(2)))


if __name__=="__main__":
    main()
