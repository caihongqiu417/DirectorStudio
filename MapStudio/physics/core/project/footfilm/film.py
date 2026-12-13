"""Composite two synchronized versions and encode the observed 24 fps frames."""
import argparse, json, os, subprocess, tempfile
from pathlib import Path
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont
from render import HOME, BASE, env, write, read, sha, np

W,H=1544,1016
panel=744
text="#ecf2fb";muted="#9ab0c7";teal="#75e1c5";red="#ff8586";amber="#f2c38b"

@lru_cache
def font(size,bold):
    return ImageFont.truetype(str(Path(os.environ["WINDIR"])/"Fonts"/("msyhbd.ttc" if bold else "msyh.ttc")),size)

def stats(meta,project,check,index):
    take=read(project/f"{index}-on.frames.json")
    source=read(check/"summary.json")
    key=f"{index}-4,240"
    trace=read(check.parent/source["trials"]/(key+".json"))
    if len(trace["frames"])!=meta["length"]:raise ValueError("Frame count mismatch")
    maxPosition=0.;maxRotation=0.
    def unit(q):return np.asarray(q)/np.linalg.norm(q)
    for a,b in zip(trace["frames"],take,strict=True):
        if (a["id"],a["tick"],a["scale"])!=(b["id"],b["tick"],b["scale"]):
            raise ValueError("Different property samples")
        maxPosition=max(maxPosition,float(np.linalg.norm(np.subtract(a["position"],b["position"]))))
        maxRotation=max(maxRotation,float(min(np.linalg.norm(unit(a["rotation"])+s*unit(b["rotation"])) for s in (1,-1))))
    if maxPosition>1.e-6 or maxRotation>1.e-6:raise ValueError("Different filmed trajectory")
    if meta["versions"][1]["source"]!=sha(project/f"{index}-on.directorpack"):
        raise ValueError("Different package")
    rows=read(check/(key+".steps.json"))
    if len(rows)!=meta["length"]*10 or any(s["tick"]!=i//10 or s["step"]!=i%10+1 or s["steps"]!=10 for i,s in enumerate(rows)):
        raise ValueError("Incomplete solver measurement")
    return dict(maxPositionMetres=maxPosition,maxQuaternionError=maxRotation,
        minima=[min(s["gapMm"] for s in rows[i:i+10]) for i in range(0,len(rows),10)])

def draw(meta,index,data,t,reverse,streams):
    im=Image.new("RGB",(W,H),"#0c1420")
    d=ImageDraw.Draw(im)
    def label(x,y,s,c=text,n=19,b=False):
        d.text((x,y),s,font=font(n,b),fill=c,anchor="lt")
    label(22,19,"脚与木箱    /    "+meta["name"],text,29,True)
    label(412,26,"反面机位" if reverse else "正面机位",teal,19,True)
    label(558,26,"左腿 · 青绿",teal,18)
    label(710,26,"右腿 · 蓝紫","#a0b6eb",18)
    label(1065,26,"原速  1×      24 fps      3 秒",muted,19)
    label(1370,20,f"F  {t:02d}   /   71",text,24,True)
    for variant,f in enumerate(streams):
        x=20+variant*760
        rows=meta["versions"][variant]["frames"]
        row=rows[t]
        total=sum(r["count"]>0 for r in rows)
        d.rounded_rectangle((x,68,x+743,931),radius=10,fill="#152335")
        label(x+15,82,"原版    ·    关节碰撞球" if not variant else "修改版    ·    表面采样点，半径 4 毫米",text if not variant else teal,21,True)
        label(x+548,85,f"全段相交   {total} / 72 帧",red if total else teal,17)
        stride=panel*(284+402)*3
        f.seek((2*index+reverse)*stride)
        upper=Image.frombytes("RGB",(panel,284),f.read(panel*284*3))
        lower=Image.frombytes("RGB",(panel,402),f.read(panel*402*3))
        im.paste(upper,(x,118));im.paste(lower,(x,407))
        for y,caption in ((131,"骨架全景  /  固定机位"),(419,"蒙皮近景  /  同步跟拍")):
            d.rounded_rectangle((x+12,y-6,x+196,y+23),radius=6,fill="#0b1725")
            label(x+22,y,caption,muted,16)
        label(x+16,826,"本帧最小间隙",muted,17)
        label(x+16,854,f"{row['gap']:.2f} 毫米",red if row["count"] else text,25,True)
        label(x+254,826,"本帧相交三角面",muted,17)
        label(x+254,854,f"{row['count']} 对",red if row["count"] else teal,25,True)
        label(x+497,826,"首次相交" if not variant else "帧内最小间隙估算",muted,17)
        if not variant:
            first=next((r for r,v in enumerate(rows) if v["count"]),None)
            label(x+497,854,"无" if first is None else f"第 {first} 帧",text,24,True)
        else:
            label(x+497,854,f"{data['minima'][t]:.2f} 毫米" if t else "起始帧",amber,24,True)
        for k,r in enumerate(rows):
            left=x+13+k*10
            d.rectangle((left,902,left+7,911),fill=red if r["count"] else "#327f7a" if k<t else "#324861")
        d.rectangle((x+12+t*10,897,x+21+t*10,916),outline=text,width=2)
    label(22,947,"作品帧实测",teal,17,True)
    label(143,947,"Unity 重开后按最终蒙皮与木箱表面计算。红色标出相交三角面，面积和对数不能表示穿入深度。",muted,17)
    label(22,978,"帧内估算",amber,17,True)
    label(143,978,"修改版每帧取 10 个求解步，箱子用实际姿态，脚和小腿顶点按相邻帧线性插值。未检查步间接触。",muted,17)
    label(1263,962,"CPU 重绘   /   动作复核",muted,18)
    return im

def encode(folder,check,still=False):
    info=read(folder/"views.json")
    dest=Path(tempfile.mkdtemp(dir=HOME,prefix="film-"))
    print(dest,flush=True)
    env(dest)
    report=dict(views=folder.name,substeps=check.name,clips=[])
    for i,m in enumerate(info["actors"]):
        if m["fps"]!=24 or m["length"]!=72:raise ValueError("Expected the two 72-frame performances")
        data=stats(m,BASE.parent/"motionfit"/info["takes"],check,i)
        with (folder/f"{i}-0.rgb").open("rb") as a,(folder/f"{i}-1.rgb").open("rb") as b:
            for reverse,name in enumerate(["front","reverse"]):
                stem=f"{i}-{name}"
                path=dest/(stem+".mp4")
                if not still:
                    if m["ticks"]!=list(range(m["length"])):raise ValueError("Missing frames")
                    args=["ffmpeg","-nostdin","-v","error","-threads","1","-filter_threads","1",
                        "-f","rawvideo","-s",f"{W}x{H}","-pix_fmt","rgb24","-framerate","24","-i","-","-an",
                        "-vf","scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
                        "-color_range","tv","-colorspace","bt709","-color_primaries","bt709","-color_trc","bt709",
                        "-c:v","libx264","-crf","15","-preset","veryfast","-threads","1","-movflags","+faststart",path]
                    proc=subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
                for j,t in enumerate(m["ticks"]):
                    if still and t!=26:continue
                    image=draw(m,j,data,t,reverse,[a,b])
                    if t in (25,26,62):image.save(dest/f"{stem}-F{t}.png")
                    if not still:proc.stdin.write(image.tobytes())
                if still:continue
                proc.stdin.close()
                if proc.wait():raise RuntimeError("Video encoding failed")
                stream=json.loads(subprocess.check_output(["ffprobe","-v","error","-threads","1","-count_frames",
                    "-select_streams","v:0","-show_entries","stream=nb_read_frames,r_frame_rate,duration,color_range,color_space,width,height","-of","json",path]))["streams"][0]
                if not (int(stream["nb_read_frames"])==72 and stream["r_frame_rate"]=="24/1" and float(stream["duration"])==3 and stream["color_range"]=="tv" and stream["color_space"]=="bt709"):
                    raise ValueError("Frame or colour mismatch")
                report["clips"].append(dict(file=path.name,actor=m["name"],sha256=sha(path),stream=stream,
                    maxTrackDifferenceM=data["maxPositionMetres"],maxUnitQuaternionDifference=data["maxQuaternionError"]))
                print(stem,stream,flush=True)
    write(dest/"film.json",report)
    return dest

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("views",type=Path)
    cli.add_argument("substeps",type=Path)
    cli.add_argument("--still",action="store_true")
    args=cli.parse_args()
    encode(HOME/args.views,BASE/"sub"/args.substeps,args.still)
