"""用临时骨骼读数探针调用客户端导入，再用未经修改的正式 Windows Player 渲染视口电影与离线静帧。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import sys

import numpy as np
from sources import parse

HERE=Path(__file__).resolve().parent
TIMING=runpy.run_path(str(HERE.parent/"PoseTiming/verify.py"))
sys.path.insert(0,str(HERE.parent/"Mocap"))
from player_import import company


def save(file,obj):
    file.write_text(json.dumps(obj,ensure_ascii=False,indent=2),"utf8")


def load(file):
    return json.loads(file.read_text("utf-8-sig"))


def execute(stock,probe,out):
    clip=out/"练习来源/alex_rom_4-eyes-and-mouth.csv"
    lex=out/"Sources/3D-LEX/angry.csv"
    cases=[("Shino",clip,"眼与嘴-练习",24,0,0,287,[0,42,105,128,164,198,229]),
           ("Sakurada",clip,"眼与嘴-换演员",30,4,0,287,[2,4,56,135,188,256,290]),
           ("HarborPilot",lex,"大学实录-领航员",24,5,0,485,[3,6,24,65,114,140,193,199])]
    allresults={}
    for actor,source,title,fps,start,first,last,frames in cases:
        jobdir=out/title;jobdir.mkdir(exist_ok=True)
        template=load(out/"机位"/(actor+"-空镜.director"))
        rows,t,signals=parse(source)
        end=int(np.ceil((t[last]-t[first])*fps-1e-5))+start
        template["fps"]=fps;template["duration"]=max(end+1,max(frames)+1)
        if actor=="HarborPilot":
            template["title"]="手语录制 · 双侧面部表演"
            template["publication"]=dict(author="导演片场",description="3D-LEX 的 ASL 词条 angry。复现此人实际面部运动；词义与演员情绪判断相互独立。",
                credits="Oline Ranum, Gomèr Otterspeer, Jari I. Andersen, Robert G. Belleman, Floris Roelofsen. 3D-LEX v1.0. CC BY 4.0. https://osf.io/6rne3/ https://aclanthology.org/2024.signlang-1.33/")
        template["actors"][0]["actions"][0]["length"]=template["duration"]
        base=jobdir/"同机位空轨.director";save(base,template)
        # VRoid 的左右闭眼分开。MakeHuman 领航员只有整脸闭眼，单眼录制无法自动映射。
        mappings=[] if actor=="HarborPilot" else [dict(source=k,shape="auto") for k in ("EyeBlinkLeft","EyeBlinkRight")]
        mappings.extend([dict(source="JawOpen",shape="Fcl_MTH_A"),dict(source="BrowInnerUp",shape="Fcl_BRW_Surprised")])
        edited=jobdir/"实录.director";measured=jobdir/"实际形态权重.json"
        job=dict(csv=str(source),save=str(edited),report=str(measured),first=first,last=last,start=start,end=end,mapping=mappings,frames=frames)
        jf=jobdir/"采样任务.json";save(jf,job)
        TIMING["command"](probe,[base],jobdir/"形态读数.log",dict(os.environ,DIRECTOR_QA_FACE_JOB=str(jf)))
        repo=load(measured);document=load(edited);actor_doc=document["actors"][0]
        abs_error=0;reseek=0
        table={};idens={}
        for row in repo["samples"]:
            values=dict(zip(row["names"],row["weights"]))
            table[row["order"],row["frame"]]=values
            for pair in mappings:
                name={"EyeBlinkLeft":"Fcl_EYE_Close_L","EyeBlinkRight":"Fcl_EYE_Close_R",
                      "JawOpen":"Fcl_MTH_A","BrowInnerUp":"Fcl_BRW_Surprised"}[pair["source"]]
                found=[v for k,v in values.items() if k.startswith(name+"@")]
                assert found,(actor,name,values)
                if start<=row["frame"]<=end:
                    expected=float(np.interp(t[first]+(row["frame"]-start)/fps,t,signals[pair["source"]]))
                    abs_error=max(abs_error,*[abs(v-expected) for v in found])
            if row["order"]=="forward":
                idens[row["frame"]]=values
            else:
                reseek=max(reseek,*[abs(v-table["forward",row["frame"]][k]) for k,v in values.items()])
        assert abs_error<.0002 and reseek<.00001,(actor,abs_error,reseek)
        assert (jobdir/"FaceCapture"/(repo["sha"]+".csv")).read_bytes()==source.read_bytes()
        if actor=="HarborPilot":assert repo["autoLeft"]==repo["autoRight"]==""
        else:assert repo["autoLeft"] and repo["autoLeft"]!=repo["autoRight"]
        if actor=="Shino":
            media=out/"开箱练习";media.mkdir(exist_ok=True)
            shutil.copyfile(edited,media/"FaceRecordingStudy.director")
            (media/"FaceCapture").mkdir(exist_ok=True)
            shutil.copyfile(source,media/"FaceCapture"/(repo["sha"]+".csv"))
        allresults[actor]=dict(source=source.name,sourceRows=len(rows),sourceSha=repo["sha"],fps=fps,start=start,end=end,curveCount=len(actor_doc["faceCurves"]),
            distinctShapeNames=len(set(repo["targetNames"])),autoLeft=repo["autoLeft"],autoRight=repo["autoRight"],maxNumericError=abs_error,
            backwardOrReopenMaxAbsError=reseek,measuredFrameWeights=idens)
        # 摄影输出用未加入探针的正式 EXE。所有像素比较都从重新打开磁盘文件开始。
        for label,file in [("实录",edited),("同机位空轨",base)]:
            TIMING["command"](stock,["--render",file,jobdir/(label+".mp4"),"--width","672","--height","448"],jobdir/(label+"-成片.log"))
    save(out/"多角色实机读数.json",allresults)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--player",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    p.add_argument("--unity-data",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"));p.add_argument("--probe",type=Path)
    a=p.parse_args();player=a.player.resolve();out=a.out.resolve()
    if a.probe:
        probe=a.probe.resolve()
    else:
        temp=Path(tempfile.mkdtemp(prefix="DirectorFaceCapture09-"))
        probe=TIMING["private_player"](player,temp,a.unity_data.resolve(),HERE/"FaceCaptureProbe.cs")
        company(probe.parent/"DirectorStudio_Data","Director Studio","DirFace"+os.urandom(4).hex())
        (out/"临时探针路径.txt").write_text(str(probe),"utf8")
    execute(player,probe,out)
