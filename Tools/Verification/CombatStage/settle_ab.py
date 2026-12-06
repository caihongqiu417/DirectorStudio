"""同一接招作品在两个正式 Windows 客户端上逐个机位导出 54 帧，合成可原速观看的收势对照。"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

from PIL import Image, ImageDraw, ImageFont

ORIGINAL="0696ba8213c1c763969fd660bb770eb28c806e5df99059232270cf95ec8f09fd"
BASELINE_DLL="a3af45fea2dd2d19db335b38c07a2d1f10cd37f5599bf5bf20f285193f51fb56"
ANGLES=("front","reverse")


def sha(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream,"sha256").hexdigest()


def write(file,obj):
    file.write_text(json.dumps(obj,ensure_ascii=False,indent=2),"utf-8")


def validated(pack,folder):
    with ZipFile(pack) as archive:
        sums=dict(line.split("  ",1)[::-1] for line in archive.read("package.sha256").decode("utf-8-sig").splitlines())
        assert set(sums)==set(archive.namelist())-{"package.sha256"}
        for name,digest in sums.items():
            dest=(folder/name).resolve()
            assert dest.is_relative_to(folder.resolve())
            raw=archive.read(name)
            assert hashlib.sha256(raw).hexdigest()==digest, name
            dest.parent.mkdir(parents=True,exist_ok=True)
            if not dest.exists() or sha(dest)!=digest:
                dest.write_bytes(raw)
    return json.loads((folder/"project.director").read_text("utf-8-sig"))


def scenes(original,version,out):
    doc=copy.deepcopy(original)
    assert doc["fps"]==24 and doc["duration"]==40 and len(doc["combatCues"])==1 and len(doc["shots"])==1
    doc["duration"]=54
    cue=doc["combatCues"][0]
    for key in ("attackTiming","reactionTiming"):
        assert cue[key]["enabled"] and cue[key].get("settleSeconds",0)==0
        if version=="07": cue[key]["settleSeconds"]=.5
    # 两版都沿用作品里保存的原全身镜。反侧只移审片机位，作品包保留导演的原摄影机和轨道。
    paths=[]
    for angle in ANGLES:
        sample=copy.deepcopy(doc)
        if angle=="reverse":
            key=sample["shots"][0]["keys"][0]
            key.update(position={"x":-2.15,"y":1.62,"z":-5.75},aim={"x":0,"y":.96,"z":.6},focal=35,focus=6,aperture=8)
        path=out/f"take-{version}-{angle}.director";write(path,sample);paths.append(path)
    return paths


def film_info(file):
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-count_frames",
        "-show_entries","stream=width,height,r_frame_rate,nb_read_frames","-of","json",file]))["streams"][0]
    assert info["r_frame_rate"]=="24/1" and int(info["nb_read_frames"])==54
    return info


def render(player, scene, movie, log):
    subprocess.run([player, "-batchmode", "-force-d3d11", "-job-worker-count", "2",
                    "-screen-width", "768", "-screen-height", "432", "-logFile", log,
                    "--render", scene, movie, "--width", "960", "--height", "540"],
                   cwd=player.parent, check=True, timeout=900)
    assert "DIRECTOR_EXPORT" in log.read_text("utf-8-sig", errors="replace")
    return film_info(movie)


def difference(before,after):
    import cv2
    import numpy as np
    streams=[cv2.VideoCapture(str(file)) for file in (before,after)]
    samples=[]
    try:
        for frame in range(54):
            batch=[s.read() for s in streams]
            assert all(ok for ok,_ in batch)
            delta=cv2.absdiff(batch[0][1],batch[1][1])
            samples.append({"frame":frame,"meanChannelDifference":round(float(delta.mean()),4),
                "fractionPixelsOver12":round(float(np.mean(delta.max(axis=2)>12)),6)})
    finally:
        for stream in streams:stream.release()
    return samples


def capture(exe,version,pack,out):
    assert sha(pack)==ORIGINAL
    dll=sha(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    if version=="06": assert dll==BASELINE_DLL
    if version=="07": assert dll!=BASELINE_DLL
    source=out/"source";source.mkdir(exist_ok=True)
    original=validated(pack,source); projects=scenes(original,version,source)
    results=[]
    for angle,scene in zip(ANGLES,projects):
        movie=out/f"{version}-{angle}.mp4"; log=out/f"{version}-{angle}.log"
        receipt=out/f"{version}-{angle}.json"
        sig={"assembly":dll,"player":sha(exe),"original":ORIGINAL,"scene":sha(scene),"angle":angle}
        previous=json.loads(receipt.read_text("utf-8")) if receipt.is_file() else {}
        if not (movie.is_file() and previous.get("inputs")==sig and previous.get("sha256")==sha(movie)):
            stream=render(exe,scene,movie,log)
            write(receipt,{"inputs":sig,"sha256":sha(movie),"stream":stream})
        results.append(json.loads(receipt.read_text("utf-8")))
    print(version,[r["sha256"] for r in results],flush=True)


def compare(out):
    marks=[]
    cmd=["ffmpeg","-hide_banner","-loglevel","error","-y"]
    for angle in ANGLES:
        for version in ["06","07"]:
            movie=out/f"{version}-{angle}.mp4"
            assert film_info(movie)["width"]==960
            cmd+=["-i",movie]
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",24)
    directed=json.loads((out/"source"/"take-07-front.director").read_text("utf-8"))["combatCues"][0]
    mark=directed["recover"]
    tail=round(directed["attackTiming"]["settleSeconds"]*24)
    for frame in range(54):
        im=Image.new("RGB",(1920,100),"#151b21");pen=ImageDraw.Draw(im)
        for x,caption in [(15,"06　原收势"),(975,"07　收势后续演 0.5 秒")]:
            pen.text((x,8),caption,font=font,fill="white")
        if frame==mark: phase="两版的收势标记"
        elif mark<frame<=mark+tail: phase="07 续演区间"
        elif frame>mark+tail: phase="续演区间之后"
        else: phase=f"收势标记在第 {mark} 帧"
        pen.text((15,52),f"上排　作品机位　　　下排　反侧复核　　　原速 24 fps　　　第 {frame:02d} / 53 帧　　　{phase}",font=font,fill="#b9cbd1")
        marks.append(im.tobytes())
    movie=out/"Settle-Rehearsal-06-vs-07-24fps.mp4"
    cmd+=["-f","rawvideo","-pix_fmt","rgb24","-video_size","1920x100","-framerate","24","-i","-",
        "-filter_complex","[0:v][1:v]hstack[top];[2:v][3:v]hstack[bot];[4:v][top][bot]vstack=inputs=3[v]",
        "-map","[v]","-map","1:a?","-frames:v","54","-c:v","libx264","-crf","17","-preset","fast",
        "-pix_fmt","yuv420p","-c:a","aac","-movflags","+faststart",movie]
    subprocess.run(cmd,input=b"".join(marks),check=True)
    write(out/"双机位逐帧画面.json",{angle:difference(out/f"06-{angle}.mp4",out/f"07-{angle}.mp4") for angle in ANGLES})
    print(movie,film_info(movie),sha(movie))


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("phase",choices=["06","07","compare"])
    p.add_argument("--player",type=Path);p.add_argument("--source",type=Path);p.add_argument("--out",type=Path,required=True)
    a=p.parse_args();out=a.out.resolve();out.mkdir(parents=True,exist_ok=True)
    if a.phase=="compare": compare(out)
    else: capture(a.player.resolve(),a.phase,a.source.resolve(),out)
