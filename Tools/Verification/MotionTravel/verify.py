"""在 Player 的演员表演入口插入一段迈步动捕，核对两副骨架的支撑脚，再导出固定机位原速对照。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

import numpy as np


here = Path(__file__).resolve().parent
root = here.parents[2]
output = root / "Evidence/MotionTravel"


def read(filename):
    return json.loads(filename.read_text("utf-8-sig"))


def positions(take, joint):
    return np.array([[point[joint][axis] for axis in "xyz"] for point in take["frames"]])


def measure():
    results = []
    for actor in ("Einar", "Sintel"):
        fixed = read(output / (actor + "-fixed.json"))
        moving = read(output / (actor + "-travel.json"))
        roots = positions(moving, "root")
        item = dict(actor=actor, frames=len(roots), fps=moving["fps"], routeKeys=moving["keys"],
                    rootTravelM=round(float(np.linalg.norm((roots[-1]-roots[0])[[0, 2]])), 3), plants=[])
        assert item["rootTravelM"] > 1
        for foot in ("Left", "Right"):
            source = positions(moving, "source" + foot)
            # 按原片的足踝速度选出至少连续四帧的支撑段。两版使用同一个作品帧窗口。
            speed = np.linalg.norm(np.gradient(source, axis=0), axis=1) * moving["fps"]
            indices = np.flatnonzero(speed < .18)
            for group in np.split(indices, np.flatnonzero(np.diff(indices) > 1) + 1):
                if len(group) < 4:
                    continue
                def drift(track):
                    horizontal = track[group][:, [0, 2]]
                    return round(float(np.linalg.norm(horizontal-horizontal[0], axis=1).max()*100), 2)
                item["plants"].append(dict(foot=foot, first=int(group[0]), last=int(group[-1]),
                    sourceCM=drift(source), fixedCM=drift(positions(fixed, foot.lower())),
                    travelCM=drift(positions(moving, foot.lower()))))
        assert len(item["plants"]) >= 2
        significant = [plant for plant in item["plants"] if plant["fixedCM"] >= 8]
        assert significant and all(plant["travelCM"] < plant["fixedCM"] for plant in significant)
        results.append(item)
    (output/"results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), "utf8")
    print(json.dumps(results, ensure_ascii=False))


def film(player):
    for name in ("fixed", "travel"):
        project = output / ("Einar-" + name + ".director")
        subprocess.run([player, "-batchmode", "-force-d3d11", "-logFile", output / (name + "-film.log"),
                        "--render", project, output / (name + ".mp4"), "--width", "832", "--height", "468"],
                       cwd=player.parent, check=True, timeout=500)
    font = "fontfile='C\\:/Windows/Fonts/msyh.ttc':fontsize=21:fontcolor=white"
    graph = (f"[0:v]pad=iw:ih+40:0:40:color=0x20252a,drawtext={font}:text='原地播放':x=16:y=6[a];"
             f"[1:v]pad=iw:ih+40:0:40:color=0x20252a,drawtext={font}:text='随动捕迈步':x=16:y=6[b];"
             "[a][b]hstack")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", output/"fixed.mp4", "-i", output/"travel.mp4",
                    "-filter_complex", graph, "-an", "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p",
                    "-movflags", "+faststart", output/"起步全身对照-24fps.mp4"], check=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("step", choices=["probe", "measure", "film"])
    ap.add_argument("--player", type=Path, default=root/"Build/Windows/DirectorStudio.exe")
    args = ap.parse_args()
    output.mkdir(parents=True, exist_ok=True)
    if args.step == "probe":
        helper = runpy.run_path(str(here.parent/"PoseTiming/verify.py"))
        with tempfile.TemporaryDirectory(prefix="DirectorMotionTravel-") as tmp:
            exe = helper["private_player"](args.player, Path(tmp), Path("D:/ProgramFiles/Unity6.2/Editor/Data"), here/"MotionTravelProbe.cs")
            subprocess.run([exe, "-batchmode", "-force-d3d11", "-logFile", output/"probe.log"],
                           env=dict(os.environ, DIRECTOR_SINGLE_TRAVEL=str(output)), cwd=exe.parent, check=True, timeout=700)
        measure()
    elif args.step == "measure":
        measure()
    else:
        film(args.player.resolve())
