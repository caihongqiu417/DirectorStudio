"""写入固定摄影机、布光与作者资料。演员面捕曲线由客户端的 ApplyFaceCapture 入口制作。"""
from pathlib import Path
import argparse
import json
import subprocess
import uuid
from sources import COMMIT, PRIMARY_FIRST, PRIMARY_LAST


def vector(x,y,z):
    return {"x":x,"y":y,"z":z}


def scene(asset, height, out):
    clip_meta=json.loads((out/"源时钟与左右通道.json").read_text("utf8"))["exercise"]
    company="Alexandre Donciu-Julin"
    if asset=="HarborPilot":
        credit="沈渡使用片场内置 MakeHuman 人体，CC0。片场完成服装与造型。"
    else:
        credit="VRoid Project / pixiv 的 "+asset+" 原始模型按 CC0 发布；片场完成格式和材质适配。"
    note=(f"{company}，alex_rom_4.csv。原始 Live Link Face 动作。固定提交 {COMMIT}。\n"
        +f"保留原始 CSV 第 {PRIMARY_FIRST}–{PRIMARY_LAST} 个数据行（从 0 数），含原表头、61 列、亚帧时间码。\n"
        +f"时码 60 fps、实际采样约 30Hz。{clip_meta['firstTimecode']} 至 {clip_meta['lastTimecode']}。\n"
        +"https://github.com/alexdjulin/LiveLinkFace-CSV-Retarget-For-Motionbuilder/tree/"+COMMIT+"/anim\n"+credit)
    publication=dict(author="导演片场",description="固定机位检验一段真人的左、右闭眼与开口，再从曲线调整一小段演出。",credits=note,
        notes=[dict(name="MIT · Alexandre Donciu-Julin.txt",text=(out/"练习来源/LICENSE-Alexandre-Donciu-Julin.txt").read_text("utf8")),
               dict(name="实录来源与裁切.txt",text=note)])
    actor_id=uuid.uuid5(uuid.NAMESPACE_URL,"studio-facecapture09/actor/"+asset).hex
    # 正面保留轻微横向角度，眼睑和唇部在直射与稳定填光下都能分开。
    shot=dict(id=uuid.uuid5(uuid.NAMESPACE_URL,"studio-facecapture09/camera/"+asset).hex,name="面部特写",start=0,target="",
              keys=[dict(frame=0,position=vector(.07,height+.015,1.18),aim=vector(0,height+.025,.025),focal=83,focus=1.13,aperture=12)])
    lamps=[dict(id="soft-key",name="左前暖主光",position=vector(-.63,height+.46,.86),color={"r":1,"g":.93,"b":.85,"a":1},
                intensity=1.5,radius=.30,range=4.4,enabled=True),
           dict(id="soft-fill",name="右前冷填光",position=vector(.72,height+.08,.82),color={"r":.77,"g":.87,"b":1,"a":1},
                intensity=.60,radius=.32,range=4.4,enabled=True),
           dict(id="edge",name="发梢轮廓光",position=vector(.62,height+.34,-.55),color={"r":.79,"g":.91,"b":1,"a":1},
                intensity=1.1,radius=.24,range=3,enabled=True)]
    doc=dict(version=1,title="镜前练习 · 左右眼与开口",fps=24,duration=231,canvasWidth=768,canvasHeight=512,
             stage=dict(set="Studio",weather="Clear",hour=14,intensity=.42),actors=[dict(id=actor_id,name=asset,asset=asset,
             position=vector(0,0,0),yaw=0,path=[],actions=[dict(start=0,length=231,clip="Idle",sourceSeconds=0,blend=0,speed=0)],
             poses=[],face=[])],shots=[shot],lamps=lamps,publication=publication,pictureSamples=64,rayBounces=4)
    return doc


def save(file,obj):
    file.write_text(json.dumps(obj,ensure_ascii=False,indent=2),"utf8")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("out",type=Path);parser.add_argument("--stills",type=Path)
    a=parser.parse_args();out=a.out.resolve();camera=out/"机位";camera.mkdir(exist_ok=True)
    for asset,height in [("Sakurada",1.68),("Shino",1.425),("HarborPilot",1.47)]:
        file=camera/(asset+"-空镜.director");save(file,scene(asset,height,out))
        if a.stills:
            exe=a.stills.resolve()
            subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(camera/(asset+".log")),"--trace-still",
                            str(file),str(camera/(asset+".png")),"--frame","0","--width","672","--height","448",
                            "--samples","48","--bounces","4"],cwd=exe.parent,check=True,timeout=140)
