"""在同一 Windows Player、同一可编辑工程和相机上比较接招起演时机。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
UNITY = Path("D:/ProgramFiles/Unity6.2/Editor/Data")
PLAYER = ROOT / "Build/Windows/DirectorStudio.exe"
EVIDENCE = ROOT / "Evidence/GuardTakeFinal"
qa = runpy.run_path(str(ROOT / "Tools/Verification/PoseTiming/verify.py"))


def record(version, baseline):
    folder = EVIDENCE / version
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="GuardTake-") as temp:
        work = Path(temp)
        player = qa["private_player"](PLAYER, work, UNITY, HERE / "GuardTakeProbe.cs")
        relative = Path("Examples/Motions/combat.json")
        shutil.copyfile(ROOT/"Assets/StreamingAssets"/relative, player.parent/"DirectorStudio_Data/StreamingAssets"/relative)
        if baseline:
            source = "Assets/Runtime/StagePlayback.Combat.cs"
            old = work / "StagePlayback.Combat.cs"
            original=subprocess.check_output(["git","show",baseline+":"+source],cwd=ROOT).decode("utf-8-sig")
            old.write_text(original.replace("internal readonly List<ActionCue> combatActions=",
                "internal Vector3 combatTravel;\n        internal readonly List<ActionCue> combatActions="),"utf8")
            response = work / "timing.rsp"
            response.write_text(response.read_text("utf8").replace('"'+source+'"','"'+old.as_posix()+'"'),"utf8")
            subprocess.run([UNITY/"NetCoreRuntime/dotnet.exe",UNITY/"DotNetSdkRoslyn/csc.dll","@"+str(response)],cwd=ROOT,check=True)
        env = dict(os.environ,GUARD_STUDY_OUTPUT=str(folder),GUARD_STUDY_AUTHOR="0" if baseline else "1",
                   GUARD_STUDY_PROJECT=str(EVIDENCE/"近身防守.director"))
        subprocess.run([player,"-batchmode","-force-d3d11","-screen-width","768","-screen-height","432",
                        "-logFile",folder/"player.log"],cwd=player.parent,env=env,timeout=400,check=True)


def vectors(frames, field):
    axes = "xyz" if field == "position" else "xyzw"
    return np.array([[[sample[k] for k in axes] for sample in f[field]] for f in frames])


def angles(a, b):
    a = a / np.linalg.norm(a,axis=-1,keepdims=True)
    b = b / np.linalg.norm(b,axis=-1,keepdims=True)
    return 2*np.degrees(np.arccos(np.clip(np.abs(np.sum(a*b,axis=-1)),0,1)))


def source_motion(data):
    library=ROOT/"Assets/StreamingAssets/Examples/Motions"
    entries=json.loads((library/"combat.json").read_text("utf-8"))["moves"]
    entry=next(m for m in entries if m["role"]=="cmuGuard")
    read=runpy.run_path(str(HERE.parent/"PairedMotion/source_hands.py"))["read_world_joints"]
    source,_=read(library/(entry["motion"]["asset"][4:]+".bvh"))
    frames=np.arange(len(data["passes"][0]["frames"]))
    t=np.clip((frames-data["start"])/(data["end"]-data["start"]),0,1)
    take=entry["firstSample"]+t*(entry["lastSample"]-entry["firstSample"])
    points={}
    for key,value in source.items():
        points[key]=np.stack([np.interp(take,np.arange(len(value)),value[:,i]) for i in range(3)],axis=-1)
        points[key]*=np.array([1,1,-1])*.056444
    return points,take


def source_picture(points,take,frame,width,height,font):
    image=Image.new("RGB",(width,height),(27,32,36));draw=ImageDraw.Draw(image)
    right=points["RightUpLeg"][0]-points["LeftUpLeg"][0];right[1]=0;right/=np.linalg.norm(right)
    front=np.cross(right,[0,1,0]);screenX=.94*front+.34*right
    origin=points["Hips"][0];floor=min(points[k][0,1] for k in ("LeftToeBase_tip","RightToeBase_tip"))
    scale=(height-54)/(points["Head_tip"][:,1].max()-floor)
    def project(k):
        p=points[k][frame]
        return width*.5+scale*np.dot(p-origin,screenX),height-18-scale*(p[1]-floor)
    draw.line((20,height-18,width-20,height-18),fill=(101,107,110),width=2)
    for chain,color in [
        (["Hips","Spine","Spine1","Neck","Head","Head_tip"],(224,225,216)),
        (["Spine1","LeftArm","LeftForeArm","LeftHand"],(234,174,95)),
        (["Spine1","RightArm","RightForeArm","RightHand"],(98,187,213)),
        (["Hips","LeftUpLeg","LeftLeg","LeftFoot","LeftToeBase_tip"],(234,174,95)),
        (["Hips","RightUpLeg","RightLeg","RightFoot","RightToeBase_tip"],(98,187,213))
    ]:
        joints=[project(k) for k in chain];draw.line(joints,fill=color,width=5,joint="curve")
        for x,y in joints:draw.ellipse((x-3,y-3,x+3,y+3),fill=color)
    draw.text((8,8),f"CMU 76_04  ·  采样 {take[frame]:.0f}",font=font,fill="white")
    return image


def compare():
    summary = {}
    for version in ("before","after"):
        data = json.loads((EVIDENCE/version/"poses.json").read_text("utf-8-sig"))
        start, launch = data["start"],data["launch"]
        passes = {p["name"]:p for p in data["passes"]}
        prep = vectors(passes["near"]["frames"],"rotation")[start:launch]
        # 和同一站位同一帧的空动作对比，剔除角色本来的待机。
        far = vectors(passes["far"]["frames"],"rotation")
        rest = vectors(passes["withoutTake"]["frames"],"rotation")
        passive = vectors(passes["contactOnly"]["frames"],"rotation")
        farLocal=vectors(passes["far"]["frames"],"local");restLocal=vectors(passes["withoutTake"]["frames"],"local")
        degrees = np.max(angles(farLocal[start:launch],restLocal[start:launch]),axis=0)
        points=vectors(passes["near"]["frames"],"position")
        feetWindow=points[start+6:data["end"]-5]
        feetSlide=np.max(np.linalg.norm((feetWindow-feetWindow[0])[:,:,[0,2]],axis=-1),axis=0)*100
        directed=vectors(passes["directorRoute"]["frames"],"position")
        authored=vectors(passes["directorReference"]["frames"],"position")
        doubleTravel=np.max(np.linalg.norm((directed-authored)[:,0,[0,2]],axis=-1))*100
        hipsAcross=points[start:launch,2]-points[start:launch,3]
        hipsAcross=hipsAcross[:,[0,2]]/np.linalg.norm(hipsAcross[:,[0,2]],axis=-1,keepdims=True)
        pelvisTurn=np.degrees(np.arccos(np.clip(hipsAcross@hipsAcross[0],-1,1)))
        wristsY=(points[:,:,1]-points[:,0:1,1])*100
        summary[version] = dict(near=passes["near"]["result"],nearImpact=passes["near"]["impact"],
            moved=passes["far"]["result"],movedReactionWeight=passes["far"]["reactionWeight"],
            preparationFrames=[start,launch-1],targetJointPeakDegreesVsRest=dict(zip(data["joints"],degrees.round(2).tolist())),
            pelvisHeadingDeviationDegrees=float(pelvisTurn.max()),nearChestPeakDegrees=float(np.max(angles(prep,prep[0]),axis=0)[1]),
            rightAnkleTravelCm=float(feetSlide[5]),feetWindow=[start+6,data["end"]-6],
            directorRouteAdditionalHipTravelCm=float(doubleTravel),
            guardHandElevationVsHipsCm=[round(float(wristsY[i,6]),2) for i in (start,launch,passes["near"]["impact"])],
            contactOnlyMissPeakDegrees=float(angles(passive,rest).max()),
            maximumReverseMm=max(p["rewindMm"] for p in passes.values()))
        assert passes["far"]["result"]=="Miss" and passes["far"]["reactionWeight"]==0
        assert passes["contactOnly"]["result"]=="Miss" and angles(passive,rest).max()<.1
        assert summary[version]["maximumReverseMm"]<.2 and doubleTravel<.1
    before,after=summary["before"],summary["after"]
    for joint in ("Chest","RightThigh","LeftThigh"):
        assert after["targetJointPeakDegreesVsRest"][joint]>before["targetJointPeakDegreesVsRest"][joint]+1
    source,take=source_motion(data)
    contact=source["RightFoot"][start+6:data["end"]-5]
    sourceDrift=np.linalg.norm((contact-contact[0])[:,[0,2]],axis=-1).max()*100
    report=dict(fps=data["fps"],frames=len(passes["near"]["frames"]),comparison=summary,
                sourceRightAnkleTravelCm=float(sourceDrift),sourceSamples=[int(take[start+6]),int(take[data["end"]-6])])
    (EVIDENCE/"起演时机复测.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),"utf8")
    print(json.dumps(report,indent=2,ensure_ascii=False))

    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",20)
    files=sorted((EVIDENCE/"after").glob("[0-9][0-9][0-9].png"))
    with Image.open(files[0]) as first:
        width,height=first.size
    movie=EVIDENCE/"格挡起势-同机位原速.mp4"
    command=["ffmpeg","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{width*2}x{height+38}",
             "-r",str(data["fps"]),"-i","-","-an","-c:v","libx264","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart",str(movie)]
    with subprocess.Popen(command,stdin=subprocess.PIPE) as ff:
        for path in files:
            image=Image.new("RGB",(width*2,height+38),(19,19,20))
            for x,label,version in [(0,"修改前","before"),(width,"修改后","after")]:
                with Image.open(EVIDENCE/version/path.name) as frame:image.paste(frame,(x,0))
                ImageDraw.Draw(image).text((x+12,height+3),f"{label}   第 {int(path.stem)} 帧   ·   {data['fps']} fps",font=font,fill="white")
            ff.stdin.write(image.tobytes())
        ff.stdin.close()
        if ff.wait():raise RuntimeError("ffmpeg 输出失败")
    command[-1]=str(EVIDENCE/"原动捕与接招-同速.mp4")
    with subprocess.Popen(command,stdin=subprocess.PIPE) as ff:
        for path in files:
            image=Image.new("RGB",(width*2,height+38),(19,19,20))
            frame=int(path.stem)
            image.paste(source_picture(source,take,frame,width,height,font),(0,0))
            with Image.open(path) as actual:image.paste(actual,(width,0))
            draw=ImageDraw.Draw(image)
            draw.text((12,height+3),"原录制选段 · 青色为演员右侧  /  画外帧保持端点",font=font,fill="white")
            draw.text((width+12,height+3),f"编辑器  ·  第 {frame} 帧  ·  {data['fps']} fps",font=font,fill="white")
            ff.stdin.write(image.tobytes())
        ff.stdin.close()
        if ff.wait():raise RuntimeError("动捕对照输出失败")


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--baseline",default="03d2bbd0c4b5dd53c432ed3ace9a3d60a4de3631")
    parser.add_argument("--compare-only",action="store_true")
    args=parser.parse_args()
    if not args.compare_only:
        record("after",None)
        record("before",args.baseline)
    compare()
