"""把工作台保存的握持与同工程的零握力版本，在正式 Windows Player 逐帧拍成两机位原速对照。"""
import argparse
import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import numpy as np

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"PartnerGripRetake"))
from check_window import film
from render import render as render_take


def hand_camera(doc):
    # 同一条旧片腕部轨迹给两次复拍提供相同的取景位置；握力变化后仍在同一镜头里比较。
    reference=HERE.parent/"PartnerGripRetake/04发行版导演走位双手逐帧.json"
    rows=json.loads(reference.read_text("utf8"))["retake"]["frames"]
    centers=np.array([[row["joints"][name+".wrist"]["worldM"] for name in ("Einar","Sintel")] for row in rows]).mean(axis=1)
    shot=copy.deepcopy(doc)
    camera=shot["shots"][0]
    initial=camera["keys"][0]
    camera["keys"]=[]
    offset=np.array([-1.2,.35,.65])
    for f in [*range(0,len(rows),4),len(rows)-1]:
        center=centers[max(0,f-2):f+3].mean(axis=0)
        key=copy.deepcopy(initial)
        key.update(frame=f,position=dict(zip("xyz",center+offset)),aim=dict(zip("xyz",center)),
                   focal=66,focus=float(np.linalg.norm(offset)),aperture=11,ease=False)
        camera["keys"].append(key)
    return shot


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("project", type=Path)
    p.add_argument("--exe", type=Path, default=film)
    p.add_argument("--take",choices=("both","support","clasp"),default="both",help="仅重拍指定的两机位；clasp 会用已拍的掌扶片合成。")
    p.add_argument("--output", type=Path, default=HERE/"双人握持正反机位-原速.mp4")
    p.add_argument("--recordings", type=Path, default=HERE.parents[2]/"Evidence/PartnerClasp/film")
    args=p.parse_args()
    directory=args.recordings.resolve()
    directory.mkdir(parents=True,exist_ok=True)
    doc=json.loads(args.project.read_text("utf-8-sig"))
    assert doc["duration"]==82 and doc["fps"]==24
    for resource in ("Motions", "Models"):
        src=args.project.parent/resource
        if src.exists() and src.resolve()!=(directory/resource).resolve():
            shutil.copytree(src,directory/resource,dirs_exist_ok=True)
    base=copy.deepcopy(doc)
    cue,=base["contacts"]
    for key in ("partnerGrip","targetGrip","partnerLoad","loadDelay","gripRoll"):
        cue.pop(key,None)
    labels=["掌面搭扶","握紧与松开"]
    for mode,label,take in zip(("support","clasp"),labels,(base,doc)):
        if args.take not in ("both",mode):
            continue
        render_take(take,label,"原机位",args.exe.resolve(),directory=directory)
        render_take(hand_camera(take),label,"反侧",args.exe.resolve(),fixed_reverse=False,directory=directory)
    if args.take=="support":
        return
    subprocess.run([sys.executable,HERE.parent/"PartnerGripRetake/films.py",
                    "--before",labels[0],"--after",labels[1],"--output",args.output.resolve(),"--recordings",directory],check=True)


if __name__=="__main__":
    main()
