"""比较两个发行 Player 对同一帧风力、时间单位与天气轨的实际响应。"""
import argparse
import copy
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image

root = Path(__file__).resolve().parents[3]
out = root / "Evidence/SeaWeather"
out.mkdir(exist_ok=True)
parser = argparse.ArgumentParser()
parser.add_argument("exe", type=Path)
parser.add_argument("version")
args = parser.parse_args()
exe = args.exe.resolve()


def v(x,y,z):
    return dict(x=x,y=y,z=z)


def render(label, project):
    folder = out / args.version
    folder.mkdir(exist_ok=True)
    doc, image, log = (folder / (label + ext) for ext in (".director",".png",".log"))
    doc.write_text(json.dumps(project,ensure_ascii=False,indent=2),"utf8")
    run = subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),"--trace-still",
                          str(doc),str(image),"--frame","24","--width","480","--samples","32","--bounces","5"],
                         cwd=exe.parent,creationflags=subprocess.CREATE_NO_WINDOW)
    if run.returncode or not image.exists():
        raise RuntimeError(log.read_text("utf8",errors="replace")[-1400:])
    return np.asarray(Image.open(image).convert("RGB")).astype(float)


def difference(a,b):
    delta=np.abs(a-b)
    return dict(mean=float(delta.mean()),changed_over_6=int((delta.max(axis=2)>6).sum()),
                pixels=int(delta.shape[0]*delta.shape[1]))


scene = dict(version=1,title="海面随风力与秒数回放",fps=24,duration=72,shutterAngle=0,
             stage=dict(set="Harbor",seed=17,hour=16,weather="Clear",intensity=1,rain=0,wind=.08),
             shots=[dict(id="shore",name="岸边观水",start=0,keys=[dict(frame=0,position=v(-4.25,.72,7.8),
                     aim=v(-3.8,-.4,10.2),focal=32,aperture=16,focus=3.2)])],
             props=[dict(id="light",name="临水灯笼",asset="Lantern",position=v(-3.7,-.45,10.7),
                         rotation=v(0,0,0),scale=v(1,1,1))],actors=[],dialogue=[],stageCues=[])
calm=render("微风",scene)
high=copy.deepcopy(scene);high["stage"]["wind"]=.92
gust=render("大风",high)
fast=copy.deepcopy(scene);fast["fps"]=48
half_time=render("相同帧号半秒",fast)
middle=copy.deepcopy(scene);middle["stage"]["wind"]=.5
steady=render("固定半风力",middle)
keyed=copy.deepcopy(scene)
keyed["stage"]["weatherKeys"]=[dict(frame=f,hour=16,power=1,rain=0,wind=w,smooth=False)
                              for f,w in [(0,.5),(8,.25),(16,.75),(24,.5)]]
track=render("天气轨中点",keyed)
cut=copy.deepcopy(scene)
cut["stage"]["wind"]=.25
new_stage=copy.deepcopy(cut["stage"])
new_stage["weatherKeys"]=[dict(frame=f,hour=16,power=1,rain=0,wind=w,smooth=False) for f,w in [(0,1),(12,.5)]]
cut["stageCues"]=[dict(frame=12,settings=new_stage)]
after_cut=render("前后场的累计风程",cut)
history=copy.deepcopy(keyed)
history["stage"]["weatherKeys"]=[dict(frame=f,hour=16,power=1,rain=0,wind=w,smooth=False) for f,w in [(0,.125),(24,.5)]]
different_wind_history=render("同一瞬时风力不同来程",history)
again=render("独立重开",scene)
stats=dict(wind=difference(calm,gust),seconds=difference(calm,half_time),
           key_vs_direct=difference(track,steady),cut_vs_direct=difference(after_cut,steady),
           wind_history=difference(different_wind_history,steady),reopen=difference(calm,again))
(out / args.version / "实测.json").write_text(json.dumps(stats,indent=2),"utf8")
print(stats,flush=True)
assert max(stats[k]["mean"] for k in ("key_vs_direct","cut_vs_direct","reopen")) < .10
if args.version=="05":
    assert stats["wind"]["mean"] < .02 and stats["seconds"]["mean"] < .02
else:
    assert min(stats[k]["changed_over_6"] for k in ("wind","seconds","wind_history")) > 100
