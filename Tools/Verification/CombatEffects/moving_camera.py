"""对普通播放器导出的整段运镜影片作开关对照，保留每帧测量和连续帧截图。"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from window import moving_shot

WIDTH, HEIGHT = 640, 360
FRAMES = 48


def frames(path):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:v:0",
                                   "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
    return np.frombuffer(raw, np.uint8).reshape(FRAMES, HEIGHT, WIDTH, 3)


def export(exe, source, film, method):
    args = [str(exe), "-batchmode", "-force-d3d11", "-logFile", str(film.with_suffix(".log")),
            method, str(source), str(film), "--width", str(WIDTH), "--height", str(HEIGHT),
            "--samples", "8", "--bounces", "2", "--no-denoise"]
    subprocess.run(args, cwd=exe.parent, check=True, timeout=350)


def measure(on, off, block):
    rows = []
    # 靠近格挡点的摄影画幅。只数新增相应颜色超过 28/255 的像素，排除大片暗部和视频编码的轻微差异。
    roi = np.s_[65:300, 130:500]
    for frame in range(FRAMES):
        a, b = on[frame][roi].astype(np.int16), off[frame][roi].astype(np.int16)
        channel, opposite = (2, 0) if block else (0, 2)
        bright = (a[:,:,channel] > b[:,:,channel]+28) & (a[:,:,channel] > a[:,:,opposite]+14)
        rows.append(int(bright.sum()))
    return rows


def main():
    exe, original, out = [Path(arg).resolve() for arg in sys.argv[1:4]]
    out.mkdir(parents=True, exist_ok=True)
    doc = moving_shot(original)
    doc["duration"] = FRAMES
    doc["shutterAngle"] = 90
    block = doc["combatCues"][0]["block"]
    for state in ("on", "off"):
        doc["combatCues"][0]["effects"]["impact"] = state=="on"
        (out / (state+".director")).write_text(json.dumps(doc, ensure_ascii=False), "utf8")
    report = dict(fps=24, frames=FRAMES, shutterAngle=90, impactFrame=30, lifetimeSeconds=.42,
                  cameraKeys=doc["shots"][0]["keys"], roi=[130,65,500,300], channel="blue" if block else "red", sequences={})
    strips = Image.new("RGB", (1280, 4*118), (27,33,37))
    for idx, (label, cmd) in enumerate([("实时","--render"),("路径追踪","--trace-movie")]):
        seq = []
        for state in ("on", "off"):
            film = out / (label+state+".mp4")
            if "--existing" not in sys.argv[4:]:
                export(exe, out/(state+".director"), film, cmd)
            seq.append(frames(film))
        counts = measure(*seq,block)
        print(label, counts[24:46], flush=True)
        report["sequences"][label] = counts
        # 取真实导出画幅中心，截取足以辨认格挡环和手掌的区域。底栏上的数字是作品帧号。
        for n in range(16):
            f = 28+n
            shot = Image.fromarray(seq[0][f]).crop((195,115,430,247)).resize((160,90))
            x, y = n%8*160, (idx*2+n//8)*118
            strips.paste(shot,(x,y))
            ImageDraw.Draw(strips).text((x+7,y+94),f"{cmd}    f{f}",fill="white")
    strips.save(out/"运镜连续帧.jpg", quality=93)
    (out/"运镜逐帧.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),"utf8")
    for counts in report["sequences"].values():
        baseline = max(counts[22:30])
        visible = [f for f in range(29, 42) if counts[f] > max(10,baseline*1.5)]
        assert visible[0] == 30 and visible[-1] >= 36, counts
        assert visible == list(range(visible[0],visible[-1]+1)), counts
    print(out/"运镜逐帧.json")


if __name__ == "__main__":
    main()
