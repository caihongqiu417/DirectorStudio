"""按作品原机位导出四次完整表演，使用正式工作台保存的现场站位。"""
import argparse
import json
from pathlib import Path
import subprocess

from PIL import Image,ImageDraw,ImageFont


def render_take(player,source,video):
    log=video.with_name(video.stem+"-出片.log")
    subprocess.run([player,"-batchmode","-force-d3d11","-job-worker-count","2","-logFile",log,
                    "--render",source,video,"--width","768","--height","432"],cwd=player.parent,check=True,timeout=600)


def film(player,folder):
    output=folder.parent
    items=[("baseline","原录制站位 · 只播演员轨"),("保留原动作","原录制站位 · 加交锋，落空"),
           ("靠近-工作台走位","对手移近 · 实际接触"),("远离-工作台走位","对手移开 · 落空")]
    cmd=["ffmpeg","-hide_banner","-loglevel","error","-y"]
    for label,title in items:
        source=folder/(label+".director")
        video=output/(label+".mp4")
        render_take(player,source,video)
        cmd+=["-i",video]
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",20)
    for row in range(2):
        bar=Image.new("RGB",(1536,48),"#182026");draw=ImageDraw.Draw(bar)
        for col in range(2):
            draw.text((12+768*col,9),items[row*2+col][1],font=font,fill="white")
        file=output/f"labels-{row}.png";bar.save(file);cmd+=["-loop","1","-framerate","24","-i",file]
    target=output/"同期动作-交锋与换位-24fps.mp4"
    cmd+=["-filter_complex","[0:v][1:v]hstack[a];[2:v][3:v]hstack[b];[4:v][a][5:v][b]vstack=inputs=4[v]",
          "-map","[v]","-frames:v","41","-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",target]
    subprocess.run(cmd,check=True)
    result=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-count_frames",
        "-show_entries","stream=nb_read_frames,r_frame_rate,width,height","-of","json",target]))["streams"][0]
    assert result["r_frame_rate"]=="24/1" and result["nb_read_frames"]=="41"
    print(target,result)
    render_take(player,folder/"保留原动作-横移镜.director",output/"同期动作-工作台横移镜-24fps.mp4")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("player",type=Path);p.add_argument("folder",type=Path)
    args=p.parse_args();film(args.player.resolve(),args.folder.resolve())
