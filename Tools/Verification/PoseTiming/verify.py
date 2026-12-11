"""验证实际骨骼四元数、连续成片和旧工程。模型、旧发行包以及用于运行的 Player 从参数指定。"""
import argparse
import copy
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import uuid
import zipfile

import numpy as np
from PIL import Image


ROOT=Path(__file__).resolve().parents[3]
TOOL=Path(__file__).resolve().parent
def write(path,data): path.write_text(json.dumps(data,ensure_ascii=False,indent=2),"utf-8")
def load(path): return json.loads(path.read_text("utf-8-sig"))
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def v(x,y,z): return dict(x=x,y=y,z=z)


def fixture(out, source, i):
    out.mkdir(parents=True,exist_ok=True)
    uid=lambda k:str(uuid.uuid5(uuid.NAMESPACE_URL,"director/pose-timing/"+str(i)+"/"+k))
    fps,start,into,hold,fade,delay=(24,8,6,12,7,5) if i==0 else (30,19,8,12,11,7)
    span=into+hold+fade-1
    points=[(0,0,False),(round(span*.17),-.32,True),(round(span*.5),1.35,False),(round(span*.75),1,False),(span,0,True)]
    curve=[dict(time=k/span,weight=value,linear=linear) for k,value,linear in points]
    roles=["Chest","RightUpperArm"] if i==0 else ["RightThigh","RightShin"]
    rotations=[v(0,-21,0),v(0,0,48)] if i==0 else [v(-24,0,0),v(52,0,0)]
    actor=uid("actor");config=[]
    if i==0:
        asset="HarborScholar";clip="Interact"
    else:
        models=out/"Models";models.mkdir(exist_ok=True)
        h=sha(source);shutil.copyfile(source,models/(h+".glb"))
        asset="castglb:"+h
        raw=source.read_bytes();g=json.loads(raw[20:20+struct.unpack_from("<I",raw,12)[0]])
        clip=g["animations"][0].get("name") or "Animation 0"
        parent={c:n for n,node in enumerate(g["nodes"]) for c in node.get("children",[])}
        def node_path(name):
            idx=next(k for k,node in enumerate(g["nodes"]) if node.get("name")==name);names=[]
            while True:
                names.append(g["nodes"][idx]["name"])
                if idx not in parent:break
                idx=parent[idx]
            return "/".join(reversed(names))
        config=[dict(asset=asset,name="舞台练习生",sourceName=source.name,scale=1,idle="(none)",walk="(none)",run="(none)",
                     joints=[dict(semantic=role,source=node_path(node)) for role,node in zip(roles,["leg_joint_R_1","leg_joint_R_2"])])]
    frames=start+span+delay+9
    key=dict(id=uid("pose"),name=["抬臂示意","屈膝试步"][i],start=start,fadeIn=into,hold=hold,fadeOut=fade,weight=1,
             joints=[dict(joint=role,degrees=rotation) for role,rotation in zip(roles,rotations)])
    doc=dict(title=["灯下示意","晨间练步"][i],version=1,fps=fps,duration=frames,canvasWidth=512,canvasHeight=320,
             importedCast=config,actors=[dict(id=actor,name=["闻绫","练习生"][i],asset=asset,position=v(0,0,0),
             yaw=0,path=[],face=[],actions=[dict(start=0,length=frames,blend=0,speed=.65 if i else .8,sourceSeconds=.1,clip=clip)],poses=[])],
             stage=dict(set="Studio",weather="Clear",hour=14,intensity=.9),shots=[dict(id=uid("camera"),name="全身",start=0,
             keys=[dict(frame=0,position=v(.8,1.48,3.5) if not i else v(2,1.35,2.6),aim=v(0,.92,0) if not i else v(0,.78,0),focal=39,focus=3.5,aperture=12)])])
    for mode in ["base","legacy","delayed","directed"]:
        pose=copy.deepcopy(key)
        if mode in ("delayed","directed"):pose["joints"][1]["delayFrames"]=delay
        if mode=="directed":pose["joints"][1]["curve"]=curve
        doc["actors"][0]["poses"]=[pose] if mode!="base" else []
        write(out/(mode+".director"),doc)
    return dict(fps=fps,start=start,delay=delay,into=into,hold=hold,fade=fade,span=span,points=points,roles=roles,rotations=rotations,actor=actor,frames=frames,clip=clip)


def private_player(stock,work,unity,probe_source=None,*,revision=None):
    player=work/"sample";shutil.copytree(stock.parent,player)
    source=ROOT
    if revision:
        # 一起还原当时的演员、贴地和回放代码，避免把不同版本的骨骼求解器拼进同一 Player。
        folders=["Assets/Runtime","Assets/Art"]
        names=subprocess.check_output(["git","ls-tree","-r","--name-only",revision,*folders],cwd=ROOT,text=True).splitlines()
        archive=work/"runtime.zip"
        subprocess.run(["git","archive","--format=zip","-o",archive,revision,*[n for n in names if n.endswith(".cs")]],cwd=ROOT,check=True)
        source=work/"revision"
        with zipfile.ZipFile(archive) as captured:captured.extractall(source)
    original = next((source / "Assets/Runtime").rglob("DirectorApp.cs"))
    modified = work / "DirectorApp.cs"
    needle="Application.runInBackground = true;"
    text=original.read_text("utf-8-sig");assert text.count(needle)==1
    probe_source=probe_source or TOOL/"PoseTimingProbe.cs"
    modified.write_text(text.replace(needle,"gameObject.AddComponent<"+probe_source.stem+">(); "+needle),"utf-8")
    rsp=max((ROOT/"Library/Bee/artifacts").glob("*P.dag/Assembly-CSharp.rsp"),key=lambda k:k.stat().st_mtime)
    lines=[x for x in rsp.read_text("utf-8-sig").splitlines() if not x.startswith(("-out:","-refout:"))]
    lines=[line for line in lines if not line.startswith(('"Assets/Runtime/','"Assets/Art/'))]
    lines.append('"'+modified.as_posix()+'"')
    for directory in ("Assets/Art","Assets/Runtime"):
        for p in sorted((source/directory).rglob("*.cs")):
            if p!=original:lines.append('"'+(p if revision else p.relative_to(ROOT)).as_posix()+'"')
    assembly=player/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"
    lines+=['"'+probe_source.as_posix()+'"','-out:"'+assembly.as_posix()+'"']
    response=work/"timing.rsp";response.write_text("\n".join(lines),"utf8")
    job=subprocess.run([str(unity/"NetCoreRuntime/dotnet.exe"),str(unity/"DotNetSdkRoslyn/csc.dll"),"@"+str(response)],cwd=ROOT,capture_output=True)
    if job.returncode:raise RuntimeError(job.stdout.decode(errors="replace")+job.stderr.decode(errors="replace"))
    return player/stock.name


def command(exe,args,log,env=None):
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),*map(str,args)],cwd=exe.parent,env=env,check=True,timeout=200)


def quat(q):
    a=np.array([q[k] for k in "xyzw"],dtype=float)
    return a/np.linalg.norm(a)


def mul(a,b):
    return np.r_[a[3]*b[:3]+b[3]*a[:3]+np.cross(a[:3],b[:3]),a[3]*b[3]-np.dot(a[:3],b[:3])]


def inverse(a):return np.r_[-a[:3],a[3]]
def distance(a,b):return math.degrees(2*math.acos(np.clip(abs(np.dot(a,b)),-1,1)))
def smooth(t):return t*t*(3-2*t)


def expected(info,frame,channel,mode):
    local=frame-info["start"]-(info["delay"] if channel==1 and mode in ("directed","delayed") else 0)
    if mode=="base" or not 0<=local<=info["span"]:return 0
    if channel==1 and mode=="directed":
        for (a,x,_),(b,y,linear) in zip(info["points"],info["points"][1:]):
            if local<=b:
                t=(local-a)/(b-a);return x+(y-x)*(t if linear else smooth(t))
        return info["points"][-1][1]
    if local<info["into"]:return smooth(local/info["into"])
    if local<info["into"]+info["hold"]:return 1
    t=(local-info["into"]-info["hold"]+1)/info["fade"]
    return 1-smooth(t)


def readings(exe,case,info):
    source={};rows={};summary={}
    for mode in ("base","legacy","delayed","directed"):
        path=case/(mode+"-raw.json")
        env=dict(os.environ,DIRECTOR_QA_TIMING_ROLES=",".join(info["roles"]),DIRECTOR_QA_TIMING_RESULT=str(path))
        command(exe,[case/(mode+".director")],case/(mode+"-probe.log"),env)
        samples=load(path)["samples"];direct={};errors=[];reverse=[];reopened=[];originals=[];mode_rows=[]
        for r in samples:
            key=(r["frame"],r["joint"]);c=info["roles"].index(r["joint"]);q=quat(r["final"])
            if r["order"]!="forward":
                errors_by_order=reverse if r["order"]=="reverse" else reopened
                errors_by_order.append(distance(q,direct[key]));continue
            direct[key]=q
            if mode=="base":source[key]=q
            base=quat(r["original"]);originals.append(distance(base,source[key]))
            axis=quat(r["axis"]);raw=mul(inverse(axis),mul(inverse(base),mul(q,axis)))
            if raw[3]<0:raw=-raw
            angles=np.array([info["rotations"][c][k] for k in "xyz"]);unit=angles/np.linalg.norm(angles)
            signed=math.degrees(2*math.atan2(np.dot(raw[:3],unit),raw[3]))
            w=expected(info,r["frame"],c,mode)
            target=np.r_[unit*math.sin(math.radians(w*np.linalg.norm(angles))/2),math.cos(math.radians(w*np.linalg.norm(angles))/2)]
            errors.append(distance(raw/np.linalg.norm(raw),target))
            mode_rows.append(dict(frame=r["frame"],joint=r["joint"],expectedWeight=round(w,7),measuredDegrees=round(signed,6),localRotation=r["final"]))
        rows[mode]=mode_rows
        summary[mode]=dict(maxRotationErrorDegrees=max(errors),reverseErrorDegrees=max(reverse),reopenErrorDegrees=max(reopened),basePoseDifferenceDegrees=max(originals))
        assert max(errors+reverse+reopened+originals)<.15,(mode,summary[mode])
    r=info["roles"][1];q0=source[(0,r)]
    summary["baseClipRangeDegrees"]=max(distance(q0,q) for (f,role),q in source.items() if role==r)
    assert summary["baseClipRangeDegrees"]>.5,(r,summary)
    write(case/"逐帧局部角度.json",rows)
    return summary


def render(exe,case,info):
    frames={}
    for mode in ("legacy","directed"):
        video=case/(mode+".mp4")
        command(exe,["--render",case/(mode+".director"),video,"--width","512","--height","320"],case/(mode+"-film.log"))
        cmd=[shutil.which("ffmpeg"),"-v","error","-i",str(video),"-f","rawvideo","-pix_fmt","rgb24","-"]
        frames[mode]=np.frombuffer(subprocess.check_output(cmd),np.uint8).reshape(-1,320,512,3)
        assert len(frames[mode])==info["frames"],(mode,len(frames[mode]),info["frames"])
    compare_movie(case)
    result={}
    for name,offset in zip(("开始","预备","超调","回稳"),[0,info["points"][1][0],info["points"][2][0],info["points"][3][0]]):
        f=info["start"]+info["delay"]+offset
        a,b=frames["legacy"][f],frames["directed"][f]
        d=np.max(np.abs(a.astype(np.int16)-b),axis=2)
        Image.fromarray(np.hstack([a,b])).save(case/(name+".png"))
        result[name]=dict(frame=f,changedRgbOver12=int((d>12).sum()))
    assert result["超调"]["changedRgbOver12"]>30,result
    return result


def compare_movie(case):
    subprocess.run([shutil.which("ffmpeg"),"-loglevel","error","-y","-i",str(case/"legacy.mp4"),
                    "-i",str(case/"directed.mp4"),"-filter_complex","[0:v][1:v]hstack=inputs=2[v]",
                    "-map","[v]","-an","-c:v","libx264","-crf","15","-pix_fmt","yuv420p","-movflags","+faststart",
                    str(case/"同镜对照.mp4")],check=True)


def old_project(stock,archive,working):
    with zipfile.ZipFile(archive) as z:z.extractall(working)
    old=next(working.rglob("DirectorStudio.exe"))
    source=next(working.rglob("WearStudy.director"))
    p=load(source);a=next(x for x in p["actors"] if x.get("poses"));pose=a["poses"][0]
    assert "curve" not in pose["joints"][0] and "delayFrames" not in pose["joints"][0]
    result={}
    for f in (pose["start"],pose["start"]+pose["fadeIn"],pose["start"]+pose["fadeIn"]+pose["hold"]):
        out=[]
        for name,exe in (("原07",old),("新构建",stock)):
            image=OUTPUT/(name+str(f)+".png")
            command(exe,["--pose-contours",source,image,"--frame",f,"--spacing",1,"--actor",a["id"]],image.with_suffix(".log"))
            out.append(np.asarray(Image.open(image).convert("RGBA")))
        result[str(f)]=int(np.any(out[0]!=out[1],axis=2).sum())
    assert all(n==0 for n in result.values()),result
    return dict(scene=source.name,projectSha256=sha(source),archiveSha256=sha(archive),differentRgbaPixels=result)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--actor",type=Path,required=True,help="Khronos CesiumMan.glb")
    p.add_argument("--player",type=Path,default=ROOT/"Build/Windows/DirectorStudio.exe")
    p.add_argument("--old",type=Path,default=ROOT/"Releases/导演片场-director-workbench-07.zip")
    p.add_argument("--out",type=Path,default=ROOT/"Evidence/PoseTiming08")
    p.add_argument("--unity-data",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    a=p.parse_args();OUTPUT=a.out.resolve();OUTPUT.mkdir(parents=True,exist_ok=True)
    work=Path(tempfile.mkdtemp(prefix="director-pose-timing-"))
    stock=work/"stock"/"DirectorStudio.exe";shutil.copytree(a.player.resolve().parent,stock.parent)
    probe=private_player(stock,work,a.unity_data);result=dict(stockAssembly=sha(stock.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),cases=[])
    for i,folder in enumerate(("灯下示意","晨间练步")):
        case=OUTPUT/folder;info=fixture(case,a.actor,i);write(case/"场次.json",info)
        result["cases"].append(dict(info=info,bones=readings(probe,case,info),render=render(stock,case,info)))
        print(folder,result["cases"][-1]["bones"],flush=True)
    result["shippedLegacy"]=old_project(stock,a.old.resolve(),work/"07")
    write(OUTPUT/"验收.json",result)
    print(result["shippedLegacy"],flush=True)
