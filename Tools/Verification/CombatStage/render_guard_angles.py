"""用两个已保存的作品包，在同一台正式客户端导出迎招与近失的两个角度。"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile
from PIL import Image, ImageDraw, ImageFont


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()

def export(player,pack,folder,miss_pack):
    source=folder/"工程";source.mkdir(parents=True,exist_ok=True)
    with ZipFile(pack) as archive:archive.extractall(source)
    original=json.loads((source/"project.director").read_text("utf-8-sig"))
    assert original["duration"]==40 and original["fps"]==24 and len(original["shots"])==1
    miss_root=folder/"落空工程";miss_root.mkdir(parents=True,exist_ok=True)
    with ZipFile(miss_pack) as archive:archive.extractall(miss_root)
    miss=json.loads((miss_root/"project.director").read_text("utf-8-sig"))
    assert [miss[k] for k in ("duration","fps")]==[original[k] for k in ("duration","fps")]
    results=[]
    for angle,position in [("正面",(.55,1.52,6.2)),("反侧",(-2.15,1.62,-5.75))]:
        for placement,work,root in [("前伸迎招",original,source),("错位落空",miss,miss_root)]:
            doc=copy.deepcopy(work)
            doc["title"]="迎上前伸"
            shot=doc["shots"][0]["keys"][0]
            shot.update(position=dict(zip("xyz",position)),aim=dict(x=0,y=.96,z=.6),focal=35,focus=6.0,aperture=8)
            label=angle+"-"+placement
            scene=root/(label+".director")
            scene.write_text(json.dumps(doc,ensure_ascii=False,indent=2),"utf8")
            movie=folder/(label+".mp4");log=folder/(label+".log")
            signature=sha(scene)+" "+sha(player.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll")
            mark=folder/(label+".capture.sha256")
            if not (mark.exists() and movie.exists() and mark.read_text()==signature):
                subprocess.run([player,"-batchmode","-force-d3d11","-screen-width","768","-screen-height","432","-logFile",log,
                               "--render",scene,movie,"--width","960","--height","540"],cwd=player.parent,check=True,timeout=600)
                mark.write_text(signature)
            stream=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-count_frames","-show_entries",
                             "stream=width,height,avg_frame_rate,duration,nb_read_frames","-of","json",movie]))["streams"][0]
            assert stream["nb_read_frames"]=="40" and stream["avg_frame_rate"]=="24/1"
            results.append(dict(case=label,sha256=sha(movie),sourceSha256=sha(scene),stream=stream))
    cmd=["ffmpeg","-loglevel","error","-y"]
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",26)
    labels=Image.new("RGBA",(1920,1080));draw=ImageDraw.Draw(labels)
    for i,record in enumerate(results):
        cmd+=["-i",str(folder/(record["case"]+".mp4"))]
        draw.text((18+(i%2)*960,12+(i//2)*540),record["case"]+"   ·   24 fps",font=font,fill="white",stroke_width=2,stroke_fill=(18,19,25))
    signs=folder/"机位字幕.png";labels.save(signs);cmd+=["-i",str(signs)]
    out=folder/"近身迎招-两种站位双机位.mp4"
    cmd+=["-filter_complex","[0:v][1:v]hstack[t];[2:v][3:v]hstack[b];[t][b]vstack[v];[v][4:v]overlay[out]",
          "-map","[out]","-an","-frames:v","40","-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",str(out)]
    subprocess.run(cmd,check=True)
    result=dict(playerSha256=sha(player),assemblySha256=sha(player.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),projectPackSha256=sha(pack),
                fps=24,frames=40,outputs=results,gridSha256=sha(out),missPackSha256=sha(miss_pack))
    (folder/"发行复拍.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),"utf8")

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("player",type=Path)
    p.add_argument("--pack",type=Path,required=True)
    p.add_argument("--miss-pack",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    export(a.player.resolve(),a.pack.resolve(),a.out.resolve(),a.miss_pack.resolve())
