"""用片场已有项目格式和原始 BVH 制作 4 秒可编辑表演，所选源帧按 CMU 的 60 Hz 计时。"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess


def vec(x,y,z):return dict(x=x,y=y,z=z)
def save(p,v):p.write_text(json.dumps(v,ensure_ascii=False,indent=2),"utf8")
def digest(data):return hashlib.sha256(data).hexdigest()


def make(repo,out):
    template=json.loads((repo/"Assets/StreamingAssets/Examples/ElliePerformance.director").read_text("utf8"))
    model=template["actors"][0]["asset"].split(":",1)[1]
    models=out/"Models";models.mkdir(exist_ok=True)
    source=repo/"Assets/StreamingAssets/Examples/Models"/(model+".glb")
    assert digest(source.read_bytes())==model
    shutil.copyfile(source,models/source.name)
    motions=out/"Motions";motions.mkdir(exist_ok=True)
    bvh=(out/"Sources/79_06.bvh").read_bytes();sha=digest(bvh);key="bvh:"+sha
    assert sha=="4f5e953201f49e2b467395d2183b8324fe53d42a89965d5c943190303ce518ce"
    (motions/(sha+".bvh")).write_bytes(bvh)
    # BVH 比原 590 帧多一个前导校准帧。保留原字节，片段速度按 60Hz 与文件 120Hz 的比值换算。
    fps,frames=24,96;frame_seconds=float(next(l for l in bvh.decode("ascii").splitlines() if l.startswith("Frame Time:")).split(":")[1])
    source_frame=222;speed=60*frame_seconds
    cue=dict(start=0,length=frames,blend=0,upperBody=False,speed=speed,
             sourceSeconds=(1+source_frame)*frame_seconds,clip=key)
    credit="Carnegie Mellon University Graphics Lab Motion Capture Database, subject 79 trial 06, hand shake. BVH conversion: Bruce Hahne, cgspeed."
    ack="The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."
    source_note="""动作目录 https://mocap.cs.cmu.edu/search.php?subjectnumber=79
原始 AMC http://mocap.cs.cmu.edu/subjects/79/79_06.amc
使用条款 https://mocap.cs.cmu.edu/
转换作者 https://sites.google.com/a/cgspeed.com/cgspeed/motion-capture/cmu-bvh-conversion
本包 BVH https://github.com/una-dinosauria/cmu-mocap/blob/09a07f54f3bbb58797325f009282d0b2048a2871/data/079/79_06.bvh
CMU 允许将数据纳入商业作品，禁止直接转售其动作数据，包括转换格式后转售。
源描述 hand shake。表演者按 CMU 原编号标注为 79；真人向空中示意，此处没有双人接触。
CMU 数据页标记 60 Hz；转换的 BVH 帧间隔 0.0083333 秒且多一帧校准。片场片段速度 0.499998，使用原动作第 223 个采样起约 4 秒。
适配时把颈关节指定为 Neck1，其余语义关节由客户端匹配。头部点头若出现在时间轨，为本地导演添加。
沈渡采用同版本片场内置 HarborPilot。人体、皮肤等使用 MakeHuman 系统 CC0 美术，服装与造型由片场适配。https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md"""
    publication=dict(author="导演片场 · 表演验证",description="固定机位记录沈渡的单人握手示意。可在演员的动作轨调整原始动捕片段，在姿势轨调整导演写入的头部动作。",
        credits=credit+" "+ack,notes=[dict(name="CMU 79_06 来源、使用条款与骨骼映射.txt",text=ack+"\n\n"+source_note)])
    actor=dict(id="12838d54b4744cc992c5fa68e88d1542",name="沈渡",asset="HarborPilot",position=vec(0,0,0),yaw=0,
               path=[],poses=[],actions=[cue],face=[])
    shot=dict(id="9ee98929576e408eaa4a9116c327bd2a",name="握手 · 固定中景",start=0,target="",
              keys=[dict(frame=0,position=vec(.78,1.46,1.98),aim=vec(.02,1.42,.06),focal=43,focus=2.08,aperture=14)])
    lamps=copy.deepcopy(template.get("lamps",[]))
    for lamp in lamps:lamp["intensity"]*=.43
    doc=dict(version=1,title="问候 · 身体动捕参考",fps=fps,duration=frames,canvasWidth=640,canvasHeight=480,
             actors=[actor],importedCast=[],importedMotions=[dict(asset=key,name="CMU 79_06 · 握手",credit=credit,
                 joints=[dict(semantic="Neck",source="Neck1")])],
             stage=dict(set="Studio",weather="Clear",hour=14,intensity=.8),shots=[shot],lamps=lamps,publication=publication)
    for name in ("动捕","导演修订"):
        variant=copy.deepcopy(doc)
        if name=="导演修订":
            # 只改一个头部姿势。视线先微抬再低头致意，余下身体仍由同一份动捕驱动。
            a=variant["actors"][0]
            a["poses"]=[dict(id="71b24dcab94c4f9484cd18c95b166aca",name="点头致意",start=16,fadeIn=8,hold=22,fadeOut=11,weight=1,
                joints=[dict(joint="Head",degrees=vec(11,0,0),curve=[dict(time=t,weight=w) for t,w in (
                    (0,0),(.175,-.22),(.53,1.20),(.72,.88),(1,0))])])]
        save(out/(name+".director"),variant)
    face=copy.deepcopy(template)
    face["title"]="Ellie · 眼睑与嘴角排演";face["fps"]=24;face["duration"]=72;face["canvasWidth"]=640;face["canvasHeight"]=480
    face["shots"][0]["keys"]=face["shots"][0]["keys"][:1];face["shots"]=face["shots"][:1]
    a=face["actors"][0];a["actions"]=[];a["poses"]=[];a["path"]=[]
    a["face"]=[dict(frame=f,sourceShapes=[dict(name="eyemask_closed",weight=lid),dict(name="mouth_smileclosed",weight=smile),
        dict(name="Mouth_Aa",weight=mouth),dict(name="mouth_Oo",weight=0),dict(name="face_scared",weight=0)]) for f,lid,smile,mouth in (
            (0,0,0,0),(10,0,.02,0),(13,.9,.04,0),(16,0,.09,0),(26,0,.28,.08),
            (37,0,.72,.05),(53,0,.62,0),(71,0,.18,0))]
    save(out/"Ellie-眼睑与嘴角排演.director",face)
    return doc


def render(exe,out,name):
    doc=out/(name+".director");video=out/(name+".mp4")
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(out/(name+".log")),"--render",str(doc),str(video),
                   "--width","640","--height","480"],cwd=exe.parent,check=True,timeout=240)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument("--repo",type=Path,required=True);cli.add_argument("--player",type=Path,required=True)
    cli.add_argument("--out",type=Path);a=cli.parse_args();folder=(a.out or a.repo/"Evidence/ActingReference08").resolve()
    make(a.repo.resolve(),folder)
    for name in ("动捕","导演修订","Ellie-眼睑与嘴角排演"):render(a.player.resolve(),folder,name)
