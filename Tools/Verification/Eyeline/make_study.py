"""Compose an editable eyeline rehearsal. All poses, cameras and targets are ordinary project values."""
import argparse
import json
import math
import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
SOURCE = ROOT / "Assets/StreamingAssets/Examples/BvhExchange.director"
TITLE = "渡口回望"


def point(x, y, z):
    return dict(x=x, y=y, z=z)


def shot(frame, name, position, aim, focal):
    key = dict(frame=frame, position=point(*position), aim=point(*aim), focal=focal,
               focus=round(math.dist(position, aim), 4), aperture=8, roll=0)
    return dict(id=f"shot{frame}", start=frame, name=name, keys=[key], target="")


def gaze(actor, frame, target, eyes, delay, head, local=(0, 0, 0)):
    return dict(id=f"{actor}{frame}", frame=frame, target=target, localPoint=point(*local),
                shiftFrames=eyes, headDelayFrames=delay, headFrames=head, eyesOnly=False)


def write_study(directory):
    directory.mkdir(parents=True, exist_ok=True)
    film = json.loads(SOURCE.read_text("utf-8-sig"))
    film.update(title=TITLE, duration=144, canvasWidth=1280, canvasHeight=720)
    giver, receiver = film["actors"]
    giver["actions"][-1]["length"] = 144 - giver["actions"][-1]["start"]
    receiver["actions"][0]["length"] = 144
    # Hold the captured wrist orientation and forearm pose across the new reaction close-up.
    for pose in receiver["poses"]:
        pose["hold"] = 144 - pose["start"] - pose["fadeIn"]
        pose["fadeOut"] = 0
        pose["joints"] = [j for j in pose["joints"] if j["joint"] != "Head"]
        if pose["id"]=="studyCompass":
            for joint in pose["joints"]:
                if joint["joint"]=="LeftUpperArm":joint["degrees"]=point(-62,8,1)
                if joint["joint"]=="LeftForearm":joint["degrees"]=point(-39,-5,47)
    receiver["poses"].append(dict(id="readDial",name="端详 · 低头，再抬起",start=42,
        fadeIn=10,hold=52,fadeOut=15,weight=1,joints=[dict(joint="Head",degrees=point(15,0,-1))]))
    for actor in (giver, receiver):
        for key in actor["face"]:
            key.update(lookAt="", eyePitch=0, eyeYaw=0)
    receiver["face"] += [dict(frame=101, blink=0, smile=.21), dict(frame=104, blink=.68, smile=.20),
                         dict(frame=107, blink=0, smile=.21), dict(frame=143, blink=0, smile=.24)]

    giver["gaze"] = [gaze("g", 0, "receiver", 1, 0, 1), gaze("g", 24, "compass", 3, 3, 8),
                     gaze("g", 72, "receiver", 4, 3, 10)]
    receiver["gaze"] = [gaze("r", 0, "giver", 1, 0, 1), gaze("r", 37, "compass", 4, 4, 10),
                        gaze("r", 104, "giver", 4, 3, 12)]
    film["shots"] = [
        shot(0, "双人 · 抬手前", (-.08, 1.53, -2.38), (-.015, 1.31, -.04), 42),
        shot(16, "旅人 · 目光示意", (-.42, 1.68, -1.00), (.24, 1.65, 0), 52),
        shot(32, "守渡人 · 看向罗盘", (.39, 1.57, -.94), (-.27, 1.47, .07), 53),
        shot(55, "交接 · 四个指尖", (-.28, 1.52, -1.48), (-.015, 1.26, -.12), 57),
        shot(75, "胸前 · 停住看盘", (-.50, 1.47, -1.62), (-.18, 1.39, -.08), 56),
        shot(96, "守渡人 · 抬眼", (.12, 1.51, -1.08), (-.22, 1.411, -.035), 45),
        shot(127, "旅人 · 接住目光", (-.40, 1.67, -1.08), (.25, 1.65, -.005), 56)]
    # The two performers establish the 180-degree line. Every camera stays on its harbour side.
    a, b = giver["position"], receiver["position"]
    cross = lambda p: (b["x"]-a["x"])*(p["z"]-a["z"]) - (b["z"]-a["z"])*(p["x"]-a["x"])
    assert all(cross(s["keys"][0]["position"]) > 0 for s in film["shots"])

    rights = ("Sakurada Fumiriya、Sendagaya Shino 造型来自 pixiv / VRoid Project，作者按 CC0 发布。"
              "\nhttps://vroid.pixiv.help/hc/en-us/articles/360014788554-Sakurada-Fumiriya"
              "\nhttps://vroid.pixiv.help/hc/en-us/articles/360013482714-Sendagaya-Shino"
              "\n黄铜罗盘、递出手势 BVH、舞台编排和镜头由导演片场示例制作者制作，可随工程复制、修改及分发。"
              "\n动作以 30 Hz 采样原创骨骼关键姿势。此段无对白。港湾、灯光与色调沿用同版本客户端和原练习的素材。")
    film["publication"] = dict(author="导演片场示例组",
        description="24 帧/秒。看第 37 帧守渡人从对手转向罗盘、第 63 帧移交，以及第 104 帧起再看对手。可以移动视线段、手腕姿势或镜头，再回放对照。",
        credits=rights, notes=[])
    out = directory / (TITLE+".director")
    out.write_text(json.dumps(film, ensure_ascii=False, indent=2), "utf-8")
    refs = [film["look"]["reference"]] + ["Motions/"+m["asset"][4:]+".bvh" for m in film["importedMotions"]]
    refs += ["Models/"+p["asset"][4:]+".glb" for p in film["props"] if p["asset"].startswith("glb:")]
    for ref in refs:
        target = directory / ref
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(SOURCE.parent / ref, target)
    (directory / "练习来源与许可.txt").write_text(rights+"\n", "utf-8")
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", nargs="?", type=Path, default=ROOT/"Evidence/Eyeline10/作者工程")
    print(write_study(parser.parse_args().directory))
