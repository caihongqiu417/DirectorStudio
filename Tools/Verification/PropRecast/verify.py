"""从片库演员与开放道具编排递物，在工作台同一接口换杯，再从两机位复拍 52 帧。"""
import argparse
import copy
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
from uuid import uuid4
from zipfile import ZipFile

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

tool = Path(__file__).resolve().parent
root = tool.parents[2]
player = root / "Build/Windows/DirectorStudio.exe"
qa = runpy.run_path(str(tool.parent / "PoseTiming/verify.py"))
v = qa["v"]
load = qa["load"]
write = qa["write"]


def fixture(work):
    examples = root / "Assets/StreamingAssets/Examples"
    original = load(examples / "BvhExchange.director")
    compass = next(p for p in original["props"] if p["id"] == "compass")
    original_action = original["actors"][0]["actions"][0]
    camera = dict(frame=0, position=v(0, 1.08, 3.55), aim=v(0, .96, 0),
                  focal=31, focus=3.55, aperture=14)
    # 选角按正式安装的电影片库名，打开后工作台会将两位演员的配置和散列写入工程。
    actors = [dict(id=name, name=name, asset="casting:"+name, position=v(x, 0, 0), yaw=yaw)
              for name, x, yaw in (("Einar", -.45, 80), ("Sintel", .45, -80))]
    actors[0]["actions"] = [dict(original_action, upperBody=True, layerWeight=.65, blend=6)]
    with ZipFile(next((root / "Tools/Guide/练习作品").glob("*Sintel*.directorpack"))) as z:
        lighting = json.loads(z.read("project.director").decode("utf-8-sig"))
    doc = dict(title="罗盘与杯 · 道具换角", fps=24, duration=52, canvasWidth=960, canvasHeight=540,
               stage=lighting["stage"], lamps=lighting["lamps"], look=lighting["look"], actors=actors,
               props=[dict(id="keepsake", name="手中道具", asset=compass["asset"], position=v(0, 1, 0),
                           scale=v(1, 1, 1), credit=compass.get("credit", ""))],
               shots=[dict(id="front", name="正面全身", start=0, keys=[camera])],
               importedMotions=original["importedMotions"])
    for folder, key, ext in [("Models",compass["asset"],".glb"),("Motions",original_action["clip"],".bvh")]:
        target = work / folder / (key.split(":")[1] + ext)
        target.parent.mkdir(exist_ok=True)
        shutil.copyfile(examples / folder / target.name, target)
    with ZipFile(root / "Tools/Guide/练习作品/自选握点·青釉杯.directorpack") as package:
        member = next(name for name in package.namelist() if name.startswith("Models/"))
        cup = work / Path(member).name
        cup.write_bytes(package.read(member))
    starting = work / "片场.director"
    write(starting, doc)
    return starting, cup


def films(exe, out):
    names = ("罗盘","青釉杯")
    cameras = ("全身","反打")
    recordings = []
    for name in names:
        doc = load(out / (name + ".director"))
        for angle in cameras:
            project = out / (name + ".director")
            if angle=="反打":
                reverse = copy.deepcopy(doc)
                key = reverse["shots"][0]["keys"][0]
                key.update(position=v(-.18,1.28,-1.72),aim=v(0,1.04,0),focal=38,focus=1.72)
                project = out / (name + "-反打.director")
                write(project,reverse)
            movie=out / (name + "-" + angle + ".mp4")
            log=movie.with_suffix(".log")
            subprocess.run([exe,"-batchmode","-force-d3d11","-logFile",log,"--render",project,movie,
                            "--width","768","--height","432"],cwd=exe.parent,check=True,timeout=900)
            recordings.append(movie)
    return recordings


def paired_films(stock,out):
    with tempfile.TemporaryDirectory(prefix="DirectorTwoCameras-") as temp:
        player_copy=qa["private_player"](stock,Path(temp),Path("D:/ProgramFiles/Unity6.2/Editor/Data"),
                                         tool/"DualCameraProbe.cs")
        subprocess.run([player_copy,"-batchmode","-force-d3d11","-logFile",out/"双机位.log"],cwd=player_copy.parent,
                       env=dict(os.environ,PROP_CAMERA_OUTPUT=str(out)),check=True,timeout=1800)
    return [out/(name+"-"+angle+".mp4") for name in ("罗盘","青釉杯") for angle in ("全身","反打")]


def compare(out, recordings, frames, labels=None, title="换道具双机位-原速"):
    captures=[cv2.VideoCapture(str(movie)) for movie in recordings]
    assert all(int(c.get(cv2.CAP_PROP_FRAME_COUNT))==frames and abs(c.get(cv2.CAP_PROP_FPS)-24)<.001
               for c in captures), "有机位未导出完整 24 fps 片段"
    size=(1536,924)
    target=out / (title+".mp4")
    enc=subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24",
                          "-video_size","1536x924","-framerate","24","-i","-","-an","-c:v","libx264",
                          "-preset","fast","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",str(target)],
                         stdin=subprocess.PIPE)
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",18)
    previous=None
    differences=np.zeros((frames-1,4))
    for frame in range(frames):
        sheet=Image.new("RGB",size,"#192229")
        draw=ImageDraw.Draw(sheet)
        current=[]
        for i,(movie,capture) in enumerate(zip(recordings,captures)):
            ok, image=capture.read()
            assert ok, (movie,frame)
            image=cv2.cvtColor(image,cv2.COLOR_BGR2RGB)
            current.append(image)
            x,y=i%2*768,i//2*462
            label=labels[i] if labels else movie.stem.replace("-","  /  ")
            draw.text((x+12,y+3),label,font=font,fill="#e3e8eb")
            draw.text((x+560,y+3),f"{frame:02} / {frames-1}    24 fps",font=font,fill="#c0d0da")
            sheet.paste(Image.fromarray(image),(x,y+30))
            if previous is not None:
                differences[frame-1,i]=cv2.absdiff(image,previous[i]).mean()
        enc.stdin.write(sheet.tobytes())
        if frame==24 and labels is None:
            sheet.save(out/"交接帧.jpg",quality=94)
        previous=current
    for cap in captures:
        cap.release()
    enc.stdin.close()
    assert enc.wait()==0
    write(out/(title+"-逐帧差.json"),dict(frames=frames,fps=24,meanAbsoluteRGBChange=differences.round(4).tolist()))


def movement(take):
    samples=take["samples"]
    positions=np.array([[s["position"][k] for k in "xyz"] for s in samples])
    rotations=np.array([[s["orientation"][k] for k in "xyzw"] for s in samples])
    rotations/=np.linalg.norm(rotations,axis=1)[:,None]
    travel=1000*np.linalg.norm(np.diff(positions,axis=0),axis=1)
    angles=np.rad2deg(2*np.arccos(np.clip(abs(np.sum(rotations[1:]*rotations[:-1],axis=1)),0,1)))
    exchange=take["transferFrame"]-1
    return dict(prop=take["name"],dimensionsMm={k:round(1000*x,2) for k,x in take["extent"].items()},
                transferFrame=exchange+1,owner=samples[exchange+1]["owner"],
                exchangeTravelMm=round(travel[exchange],2),exchangeTurnDegrees=round(angles[exchange],2),
                largestStepMm=round(max(travel),2),stepEndFrame=int(np.argmax(travel))+1,
                largestTurnDegrees=round(max(angles),2),turnEndFrame=int(np.argmax(angles))+1,
                rewindMm=take["maxRewindMm"],rewindDegrees=take["maxRewindDegrees"])


def release_check(stock,out):
    target=out/"收手对照.json"
    with tempfile.TemporaryDirectory(prefix="DirectorRelease-") as temp:
        exe=qa["private_player"](stock,Path(temp),Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"ReleaseProbe.cs")
        checks=[("收手对照",{"PROP_RELEASE_DATA":str(target)}),
                ("递出者躯干",{"PROP_GIVER_CHECK":str(out/"递出者躯干.json")}),
                ("作品包冷开",{"PROP_RECAST_PACKS":str(tool),"PROP_RECAST_TEST_DOCS":str(Path(temp)/"作品")})]
        for name,env in checks:
            subprocess.run([exe,"-batchmode","-nographics","-logFile",out/(name+".log"),out/"青釉杯.director"],
                           cwd=exe.parent,env=dict(os.environ,**env),check=True,timeout=1500)
    return release_motion(out)


def release_motion(out):
    rows=load(out/"收手对照.json")["rows"]
    summary=[]
    for mode in dict.fromkeys(r["mode"] for r in rows):
        take=[r for r in rows if r["mode"]==mode]
        item=dict(mode=mode)
        for key in ("palm","wrist","elbow","shoulder","prop","wristRotation","elbowRotation","propRotation"):
            rotation=key.endswith("Rotation")
            values=np.array([[r[key][j] for j in ("xyzw" if rotation else "xyz")] for r in take])
            if rotation:
                values/=np.linalg.norm(values,axis=1)[:,None]
                step=np.rad2deg(2*np.arccos(np.clip(abs(np.sum(values[:-1]*values[1:],axis=1)),0,1)))
            else:step=1000*np.linalg.norm(np.diff(values,axis=0),axis=1)
            item[key]=dict(peak=round(float(max(step)),3),endFrame=take[int(np.argmax(step))+1]["frame"])
        summary.append(item)
    write(out/"收手对照汇总.json",summary)
    return summary


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player",type=Path,default=player)
    parser.add_argument("--out",type=Path,default=root/"Evidence/PropRecast")
    parser.add_argument("--films-only",action="store_true")
    parser.add_argument("--probe-only",action="store_true")
    parser.add_argument("--paired",action="store_true",help="一次求值后用同一渲染器导出两机位，供同时审片")
    parser.add_argument("--release-only",action="store_true",help="比较原素材、原交接和延长收手的掌腕轨迹")
    parser.add_argument("--compare-before",type=Path,help="对比指定目录已录的原版和本目录已录的新版青釉杯")
    args=parser.parse_args()
    exe=args.player.resolve();out=args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    if args.compare_before:
        movies=[folder/("青釉杯-"+angle+".mp4") for folder in (args.compare_before.resolve(),out)
                for angle in ("全身","反打")]
        labels=[name+"  /  "+angle for name in ("正式收手","单层缓动候选") for angle in ("全身","反打")]
        compare(out,movies,load(out/"青釉杯.director")["duration"],labels,title="青釉杯-正式与淘汰候选-原速")
        return
    if args.release_only:
        print(release_check(exe,out))
        return
    if not args.films_only:
        with tempfile.TemporaryDirectory(prefix="DirectorPropRecast-") as temp:
            work=Path(temp)
            initial,cup=fixture(work)
            probe=qa["private_player"](exe,work,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"PropRecastProbe.cs")
            # 与用户的正式窗口隔开草稿、最近作品和导入缓存。
            data=probe.parent / "DirectorStudio_Data"
            meta=data / "globalgamemanagers"
            content=meta.read_bytes()
            assert content.count(b"Director Studio")==1
            company="RecastQA"+uuid4().hex[:7]
            meta.write_bytes(content.replace(b"Director Studio",company.encode("ascii")))
            (data / "app.info").write_text(company+"\n导演片场\n","utf8")
            subprocess.run([probe,"-batchmode","-nographics","-logFile",out/"工作台.log",initial],cwd=probe.parent,
                           env=dict(os.environ,PROP_RECAST_OUTPUT=str(out),PROP_RECAST_CUP=str(cup)),
                           check=True,timeout=1800)
    report=load(out/"现场读数.json")
    a,b=report["takes"]
    assert a["asset"]!=b["asset"] and a["id"]==b["id"]
    assert max(abs(a["extent"][axis]-b["extent"][axis]) for axis in "xyz")>.02
    assert all(abs(a[hand]["y"]-b[hand]["y"])>.03 for hand in ("give","take"))
    assert all(len(t["samples"])==52 for t in (a,b))
    write(out/"道具逐帧运动汇总.json",[movement(a),movement(b)])
    if not args.probe_only:
        recordings=paired_films(exe,out) if args.paired else films(exe,out)
        compare(out,recordings,len(a["samples"]))
    print(out)


if __name__=="__main__":
    main()
