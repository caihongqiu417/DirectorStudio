"""用公开 2PB 原件和两名演员，经独立 Windows Player 创建、复开和全段复测可编辑作品包。"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile
import zipfile

import numpy as np


TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[2]
QA = runpy.run_path(str(ROOT / "Tools/Verification/PoseTiming/verify.py"))
UPSTREAM = TOOL / "Upstream"
COMMIT = "0df1d5635e0d2aabe6d0d3ce4c06bd6aaa44d242"
URL = "https://github.com/hubertshum/InHAC-Interaction-Based-Human-Activity-Comparison/tree/" + COMMIT
CITATION = ("Yijun Shen, Longzhi Yang, Edmond S. L. Ho and Hubert P. H. Shum (2020), "
            "Interaction-Based Human Activity Comparison, IEEE TVCG 26(8), doi:10.1109/TVCG.2019.2893247. "
            "InHAC-2PB D2.2 take 32, GPL-3.0. " + URL)


def write(file, obj):
    file.write_text(json.dumps(obj, ensure_ascii=False, indent=2), "utf-8")


def vec(x, y, z):
    return dict(x=x, y=y, z=z)


def prepare(out):
    motion_dir = out / "Motions"
    motion_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(ROOT / "Tools/Guide/练习作品/旅行装Sintel-选角试镜.directorpack") as cast:
        doc = json.loads(cast.read("project.director").decode("utf-8-sig"))
        for name in cast.namelist():
            if name.startswith("Models/"):
                cast.extract(name, out)
    imported, stage, roots = [], [], []
    for i in range(2):
        filename = f"32_C{i}.bvh"
        raw = (UPSTREAM / filename).read_bytes()
        # 上游此 take 的 ROOT OFFSET 重复第一个绝对位置。片场按 OFFSET + 通道求世界位置；
        # 仅清零这个偏移，保留原始双人位置、旋转、全部采样和所有子骨的静止姿势。
        converted, changed = re.subn(rb"(ROOT Hips\s*\{\s*OFFSET )[^\r\n]+", rb"\g<1>0 0 0", raw, count=1)
        header, data = raw.split(b"MOTION")
        frame_count, time_step, values = data.strip().split(b"\n", 2)
        coords = np.loadtxt(io.BytesIO(values))[:, :3]
        offset = np.fromstring(re.search(rb"OFFSET ([^\r\n]+)", header)[1].decode(), sep=" ")
        assert changed == 1 and np.allclose(offset, coords[0], atol=.001)
        assert len(coords) == int(frame_count.split(b":")[1]) == 99
        assert abs(float(time_step.split(b":")[1])*60-1) < .00001
        roots.append(coords)
        role = ["进身", "闪避与回应"][i]
        for source, label in [(raw, "原件"), (converted, "片场")]:
            digest = hashlib.sha256(source).hexdigest()
            (motion_dir / (digest + ".bvh")).write_bytes(source)
            item = dict(asset="bvh:"+digest, name=f"{role} · {label}", credit=CITATION+" "+filename)
            if source == converted:
                item["joints"] = [dict(semantic="LeftShoulder", source="LeftShoulder1")]
                item["credit"] += " 修改：仅 ROOT OFFSET 清零，完整可编辑原件另附。"
                stage.append(item)
            imported.append(item)
    take = dict(name="进退对练", a=stage[0], b=stage[1], firstA=0, firstB=0, metersPerUnit=.01)
    write(out/"take.json", take)
    doc.update(title="同期拳击 · 进退对练", fps=24, duration=41, canvasWidth=960, canvasHeight=540,
               importedMotions=imported, pictureSamples=1, movieSamples=1, shutterAngle=0)
    for i, a in enumerate(doc["actors"]):
        a.update(position=vec(-.8 if i==0 else .8, 0, 0), yaw=90 if i==0 else -90,
                 path=[], actions=[], poses=[], face=[], gaze=[], faceCurves=[])
    shot = doc["shots"][4]
    key = shot["keys"][0]
    key.update(frame=0, position=vec(-5.65, 1.32, 2.4), aim=vec(-.31, .94, .8), focal=40, focus=5.6, aperture=12)
    shot.update(name="进退对练 · 全身", start=0, keys=[key]); doc["shots"] = [shot]
    for key in ["dialogue", "bodyTakes", "boards", "props", "contacts", "handoffs", "combatCues"]:
        doc[key] = []
    pub=doc["publication"]
    pub.update(author="Director Studio 排练", description="两位演员按同一场拳击动捕排演进身、闪避与回应。源动作99帧，放在24 fps时间线共41帧。",
               credits=CITATION)
    pub["notes"].extend([dict(name="InHAC 原作者、论文与资产许可", text=(UPSTREAM/"README-upstream.md").read_text("utf-8")),
                         dict(name="InHAC 原件与派生 BVH 的 GPL v3 全文", text=(UPSTREAM/"COPYING").read_text("utf-8")),
                         dict(name="动作处理", text=CITATION+"\n每条原始 BVH 保留在工程动作库的「原件」项。两条「片场」轨仅把 ROOT OFFSET 归零。源文件按绝对厘米提供根的位置。左锁骨对应 LeftShoulder1，无独立颈部、手指或面部数据。")])
    path = out/"空场.director"
    write(path, doc)
    return path, np.array(roots)


def analyze(out, roots):
    data=json.loads((out/"joints.json").read_text("utf-8-sig"))
    take=json.loads((out/"take.json").read_text("utf-8"))
    assert data["fps"]==24 and data["length"]==len(data["frames"])==41
    raw_time=np.arange(99)*.0166667
    film_time=np.minimum(np.arange(41)/24,raw_time[-1])
    horizontal=[np.stack([np.interp(film_time,raw_time,side[:,axis]) for axis in (0,2)],axis=1) for side in roots]
    source=np.linalg.norm(horizontal[1]-horizontal[0],axis=1)*.01
    def xy(point): return np.array([point["x"],point["z"]])
    route=np.array([np.linalg.norm(xy(f["rootA"])-xy(f["rootB"])) for f in data["frames"]])
    assert abs(route[0]-source[0])<.001
    for actor in ["a","b"]:
        p=np.array([[[joint[k] for k in ("x","y","z")] for joint in f[actor]] for f in data["frames"]])
        assert np.isfinite(p).all() and max(np.ptp(p[:,3:5,:],axis=0).flatten())>.1
    doc=json.loads((out/"进退对练.director").read_text("utf-8-sig"))
    with zipfile.ZipFile(out/"同期拳击·进退对练.directorpack") as package:
        assert sum(m.startswith("Motions/") for m in package.namelist())==4
        assert sum(m.startswith("Models/") for m in package.namelist())==2
        assert any(b"GNU GENERAL PUBLIC LICENSE" in package.read(m) for m in package.namelist() if m.startswith("Credits/"))
        for f in UPSTREAM.glob("*.bvh"):
            raw=f.read_bytes()
            assert package.read("Motions/"+hashlib.sha256(raw).hexdigest()+".bvh")==raw
    result=dict(original=URL,fps=24,originalHz=60,originalSamples=99,frames=41,binding=[data["bindingA"],data["bindingB"]],
        sourceGapM=np.round(source,4).tolist(),routeGapM=np.round(route,4).tolist(),routeGapMaxDiffM=round(float(max(abs(route-source))),4),
        routeKeys=[len(a["path"]) for a in doc["actors"]],rewindMM=data["rewindMM"],reopenMM=data["reopenedMM"],
        sha256={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in UPSTREAM.iterdir()},
        motionAssets=[take["a"]["asset"],take["b"]["asset"]])
    write(out/"measurements.json",result)
    return result


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--out",type=Path,default=ROOT/"Evidence/PairedBoxing")
    cli.add_argument("--player",type=Path,default=ROOT/"Build/Windows/DirectorStudio.exe")
    cli.add_argument("--no-film",action="store_true")
    args=cli.parse_args();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    project,roots=prepare(out)
    with tempfile.TemporaryDirectory(prefix="DirectorInHACPlayer-") as tmp:
        player=QA["private_player"](args.player.resolve(),Path(tmp),Path("D:/ProgramFiles/Unity6.2/Editor/Data"),TOOL/"PairedBoxingProbe.cs")
        subprocess.run([player,"-batchmode","-force-d3d11","-logFile",out/"排练.log",project],cwd=player.parent,
                       env=dict(os.environ,PAIRED_BOXING_OUT=str(out)),check=True,timeout=600)
        facts=analyze(out,roots)
        print("两轨映射",facts["binding"],"根间距最大差米",facts["routeGapMaxDiffM"],flush=True)
        if not args.no_film:
            film=out/"进退对练-原速全身.mp4"
            exe=args.player.resolve()
            subprocess.run([exe,"-batchmode","-force-d3d11","-logFile",out/"全段回放.log",
                            "--render",out/"进退对练.director",film,"--width","960","--height","540"],
                           cwd=exe.parent,check=True,timeout=600)
            streams=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v:0","-show_entries",
                "stream=r_frame_rate,nb_frames","-of","json",film]))["streams"]
            assert len(streams)==1 and streams[0]["r_frame_rate"]=="24/1" and int(streams[0]["nb_frames"])==facts["frames"]
