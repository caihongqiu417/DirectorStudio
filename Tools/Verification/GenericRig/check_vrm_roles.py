"""用两个独立 VRM、匿名节点和随机工程比较实际 Player 绘制的演员姿势剪影。"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import random
import struct
import subprocess
import uuid

from PIL import Image
import numpy as np


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def make_case(source, folder, case, seed):
    rng = random.Random(seed)
    uid = lambda: str(uuid.UUID(int=rng.getrandbits(128), version=4))
    v = lambda x, y, z: dict(x=x, y=y, z=z)
    data = source.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    header = json.loads(data[20:20 + size])
    if case == 0:
        roles = {b["bone"]: b["node"] for b in header["extensions"]["VRM"]["humanoid"]["humanBones"]}
        fps, start, side, angle = 24, 13, "Left", -65
    else:
        bones = header["extensions"]["VRMC_vrm"]["humanoid"]["humanBones"]
        roles = {name: bone["node"] for name, bone in bones.items()}
        fps, start, side, angle = 30, 79, "Right", 65
    arm = side + "UpperArm"
    source_role = arm[:1].lower() + arm[1:]
    actor, shot, pose, title = [uid() for _ in range(4)]
    models = folder / "Models"
    models.mkdir(parents=True, exist_ok=True)
    for n in header["nodes"]:
        n["name"] = uid()
    parent = {child: i for i, n in enumerate(header["nodes"]) for child in n.get("children", [])}
    p, parts = roles[source_role], []
    while True:
        parts.append(header["nodes"][p]["name"])
        if p not in parent:
            break
        p = parent[p]
    manual_path = "/".join(reversed(parts))
    text = json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    text += b" " * (-len(text) % 4)
    tail = data[20 + size:]
    renamed = struct.pack("<4sIII4s", b"glTF", 2, 20 + len(text) + len(tail), len(text), b"JSON") + text + tail
    for name, model, joints, enabled in (
            ("named", data, [], True), ("renamed", renamed, [], True), ("shifted", renamed, [], True), ("no-pose", renamed, [], False),
            ("manual", renamed, [dict(semantic=arm, source=manual_path)], True),
            ("disabled", renamed, [dict(semantic=arm, source="(none)")], True)):
        digest = sha256(model).hexdigest()
        if not (models / (digest + ".glb")).exists():
            (models / (digest + ".glb")).write_bytes(model)
        asset = "castglb:" + digest
        body = dict(id=actor, name=actor, asset=asset, position=v(0, 0, 0), yaw=0, path=[], actions=[], face=[],
                    poses=[dict(id=pose, name=pose, start=start, fadeIn=fps//4, hold=fps, fadeOut=fps//4, weight=1,
                                joints=[dict(joint=arm, degrees=v(0, 0, angle))])] if enabled else [])
        cast = dict(asset=asset, name=actor, sourceName=source.name, scale=1, yaw=180 if case==0 else 0,
                    joints=joints, faces=[], idle="(none)", walk="(none)", run="(none)")
        record = dict(version=1, title=title, fps=fps, duration=start+2*fps, canvasWidth=640, canvasHeight=480,
                      importedCast=[cast], actors=[body], stage=dict(set="Studio", weather="Clear", hour=12, intensity=.7),
                      shots=[dict(id=shot, name=shot, start=0, keys=[
                          dict(frame=0, position=v(.12 if case==0 else -.14,1.18,3.5), aim=v(0,1.15,0), focal=45,
                               focus=3.5, aperture=11)])])
        if name=="shifted":
            # 同一动作改成双倍帧率，整段后移 17 帧；取相同物理时刻验收。
            record["fps"]=fps*2
            record["duration"]=record["duration"]*2+17
            for key in body["poses"]:
                key["start"]=2*key["start"]+17
                for field in ("fadeIn","hold","fadeOut"):
                    key[field]*=2
        write_json(folder / (name + ".director"), record)
    return dict(actor=actor, shot=shot, pose=pose, title=title, fps=fps, start=start, frame=start+fps//2,
                semantic=arm, degrees=angle, sourceSha=sha256(data).hexdigest(), renamedSha=sha256(renamed).hexdigest())


def render(exe, folder, info, label):
    output = folder / label
    output.mkdir(exist_ok=True)
    names = ["named", "renamed", "no-pose", "manual", "disabled", "shifted"]
    images = {}
    for name in names:
        img = output / (name + ".png")
        at=2*info["frame"]+17 if name=="shifted" else info["frame"]
        subprocess.run([str(exe), "-batchmode", "-force-d3d11", "-logFile", str(output / (name + ".log")),
                        "--pose-contours", str(folder / (name + ".director")), str(img), "--actor", info["actor"],
                        "--frame", str(at), "--spacing", "2" if name=="shifted" else "1"], cwd=exe.parent, check=True, timeout=120)
        pixels = np.array(Image.open(img).convert("RGBA"))
        images[name] = np.all(pixels==[244,246,239,255],axis=2)
        assert images[name].sum() >= 200, "画面没有可量取的演员轮廓"
    def delta(a, b):
        return int(np.sum(images[a] != images[b]))
    result = dict(rgbaSize=list(pixels.shape[:2][::-1]), whiteContourPixels={n:int(v.sum()) for n,v in images.items()},
                  authoredVsNeutral=delta("renamed", "no-pose"), rawNamesVsUuid=delta("named", "renamed"),
                  explicitVsDeclared=delta("manual", "renamed"), disabledVsNeutral=delta("disabled", "no-pose"),
                  manualControlDifference=delta("manual", "no-pose"),
                  shiftedDoubleFpsDifference=delta("renamed","shifted"),
                  referenceNamedDifference=delta("named", "no-pose"),
                  assemblySha=sha256((exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll").read_bytes()).hexdigest())
    write_json(output/"result.json",result)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vrm0",type=Path)
    parser.add_argument("vrm1",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("player",type=Path)
    parser.add_argument("version",choices=["before","after"])
    parser.add_argument("--seed",type=int,default=80167)
    args=parser.parse_args()
    for index, source in enumerate((args.vrm0,args.vrm1)):
        folder = args.output.resolve() / ("case" + str(index))
        info = make_case(source,folder,index,args.seed+index)
        write_json(folder/"case.json",info)
        result=render(args.player.resolve(),folder,info,args.version)
        print(index,args.version,result,flush=True)
        assert result["manualControlDifference"] > 80 and result["disabledVsNeutral"] == 0 and result["shiftedDoubleFpsDifference"] == 0, result
        if args.version=="after":
            assert result["rawNamesVsUuid"] == 0 and result["explicitVsDeclared"] == 0 and result["authoredVsNeutral"] > 80, result
        else:
            assert result["authoredVsNeutral"] == 0 and result["rawNamesVsUuid"] > 80, result
