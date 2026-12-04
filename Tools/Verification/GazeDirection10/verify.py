"""Validate gaze timing, interrupted turns, live worn targets and old projects in an isolated Player."""
import argparse
import copy
import json
import math
import os
from pathlib import Path
import runpy
import sys
import tempfile
import uuid

import numpy as np

tool=Path(__file__).resolve().parent
root=tool.parents[2]
timing=runpy.run_path(str(tool.parent/"PoseTiming/verify.py"))
sys.path.insert(0,str(tool.parent/"Mocap"))
from player_import import company

def v(x,y,z):return dict(x=x,y=y,z=z)
def write(file,doc):file.write_text(json.dumps(doc,ensure_ascii=False,indent=2),"utf8")
def qdelta(q,p):
    a=np.array([q[k] for k in "xyzw"]);b=np.array([p[k] for k in "xyzw"])
    return math.degrees(2*math.acos(min(1,abs(a@b)/(np.linalg.norm(a)*np.linalg.norm(b)))))
def vdelta(a,b):return np.linalg.norm([a[k]-b[k] for k in "xyz"])
def prepare():
    actor,mate,prop=[str(uuid.uuid4()) for _ in range(3)]
    def cue(f,target,eye,delay,head,only=False):
        return dict(id=str(uuid.uuid4()),frame=f,target=target,localPoint=v(.12,.04,-.03),
                    shiftFrames=eye,headDelayFrames=delay,headFrames=head,eyesOnly=only)
    first=dict(id=actor,name="前景",asset="Shino",position=v(0,0,0),yaw=0,
               face=[dict(frame=0,smile=.44)],gaze=[cue(2,mate,8,6,8),cue(10,prop,6,4,6),cue(17,"@camera",2,0,3,True),
                                                cue(26,"",4,1,4),cue(35,"missing-"+prop,2,0,2),cue(43,prop,0,0,0)])
    second=dict(id=mate,name="搭档",asset="Sakurada",position=v(.50,0,1.1),yaw=185,
                path=[dict(frame=0,position=v(.50,0,1.1),yaw=185),dict(frame=46,position=v(-.58,0,1.3),yaw=162)],
                gaze=[cue(2,actor,7,3,10)])
    return dict(version=1,title="回望与手边标记",fps=30,duration=49,actors=[first,second],
        props=[dict(id=prop,asset="Crate",name="持有的标记",scale=v(.15,.17,.13),wear=[
            dict(id=str(uuid.uuid4()),start=0,end=48,actor=mate,joint="RightHand",offset=v(.08,.04,.06),rotation=v(0,27,0))])],
        shots=[dict(id=str(uuid.uuid4()),name="试拍",start=0,keys=[
            dict(frame=0,position=v(-.55,1.62,1.75),aim=v(0,1.45,0),focal=60)])],
        stage=dict(set="Studio",intensity=.7,hour=12))

def exercise(exe,out):
    normal=prepare();actor=normal["actors"][0]["id"]
    baseline=copy.deepcopy(normal)
    for a in baseline["actors"]:a.pop("gaze")
    legacy=copy.deepcopy(baseline);legacy["actors"][0]["face"][0].update(lookAt=legacy["actors"][1]["id"],eyeYaw=3)
    reordered=copy.deepcopy(normal);reordered["actors"].reverse()
    differentRate=copy.deepcopy(normal);differentRate["fps"]=60
    first=copy.deepcopy(normal);first["actors"][0]["gaze"]=first["actors"][0]["gaze"][:1]
    second=copy.deepcopy(normal);second["actors"][0]["gaze"]=second["actors"][0]["gaze"][:2]
    variants={"编排":normal,"无轨":baseline,"旧表情视线":legacy,"交换排列":reordered,"六十帧":differentRate,
              "仅前拍":first,"仅前两拍":second}
    data={}
    for label,doc in variants.items():
        source=out/(label+".director");write(source,doc)
        samples=out/(label+".json");env=dict(os.environ,DIRECTOR_GAZE_QA=str(samples))
        timing["command"](exe,[source],out/(label+".log"),env)
        rows=json.loads(samples.read_text(encoding="utf-8-sig"))["rows"]
        data[label]={(p["order"],p["frame"],p["actor"]):p for p in rows}
    def at(case,f,order="forward",who=actor):return data[case][order,f,who]["gaze"]
    head="headLocalRotation";left="leftEyeLocalRotation";right="rightEyeLocalRotation"
    seekErrors=[]
    for frame in range(49):
        for bone in [head,left,right]:
            for who in [a["id"] for a in normal["actors"]]:
                s=at("编排",frame,who=who)
                for order in ["reverse","reopen"]:
                    error=qdelta(s[bone],at("编排",frame,order,who)[bone]);seekErrors.append(error)
                    assert error<.003,(frame,who,order,bone)
                assert qdelta(s[bone],at("交换排列",frame,who=who)[bone])<.003
    for frame,factor in [(2,0),(4,.15625),(6,.5),(8,.84375)]:
        sample=at("编排",frame)
        assert abs(sample["eyeProgress"]-factor)<1e-5 and sample["headProgress"]==0
        assert abs(sample["eyeProgress"]-at("六十帧",frame)["eyeProgress"])<1e-5
    headIsLate=qdelta(at("编排",6)[head],at("无轨",6)[head])
    eyeLeads=qdelta(at("编排",6)[left],at("无轨",6)[left])
    assert headIsLate<.003 and eyeLeads>.25
    preempted=qdelta(at("编排",10)[head],at("无轨",10)[head])
    assert preempted>.12 and at("编排",10)["headProgress"]==0
    boundaryErrors=[qdelta(at("编排",frame)[bone],at(reference,frame)[bone])
                    for frame,reference in [(10,"仅前拍"),(17,"仅前两拍")] for bone in [head,left,right]]
    assert max(boundaryErrors)<.003
    assert qdelta(at("编排",21)[head],at("无轨",21)[head])<.003
    assert qdelta(at("编排",21)[left],at("无轨",21)[left])>.4
    for frame in [32,39]:
        assert not at("编排",frame)["hasTargetPoint"]
        assert max(qdelta(at("编排",frame)[b],at("无轨",frame)[b]) for b in [head,left,right])<.003
    propErrors=[]
    for frame in list(range(10,17))+list(range(43,49)):
        row=data["编排"]["forward",frame,actor];s=row["gaze"]
        assert s["hasTargetPoint"]
        propErrors.append(vdelta(s["targetPoint"],row["propPoint"]))
    assert max(propErrors)<1e-5
    legacyMotion=qdelta(at("旧表情视线",6)[head],at("无轨",6)[head]);assert legacyMotion>1
    assert not at("旧表情视线",6)["cueId"]
    write(out/"实测摘要.json",dict(program=str(exe),cases=list(variants),fps=[30,60],actor=actor,
          framesPerPass=49,seekModes=["forward","reverse","reopen"],jointComparisonsToleranceDegrees=.003,
          maxRepeatedJointErrorDegrees=max(seekErrors),maxInterruptedBoundaryErrorDegrees=max(boundaryErrors),
          privateAssemblySha256=timing["sha"](exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),
          eyeBeforeHeadDegrees=eyeLeads,headBeforeDelayDegrees=headIsLate,interruptedHeadDegrees=preempted,
          legacyHeadDegrees=legacyMotion,maxCurrentHandPropTargetErrorMeters=max(propErrors)))

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--player",type=Path,required=True);p.add_argument("--unity-data",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True);p.add_argument("--probe",type=Path);a=p.parse_args()
    out=a.out.resolve();out.mkdir(parents=True,exist_ok=True)
    if a.probe:exe=a.probe.resolve()
    else:
        tmp=Path(tempfile.mkdtemp(prefix="GazeDirection10-"))
        exe=timing["private_player"](a.player.resolve(),tmp,a.unity_data.resolve(),tool/"GazeTrackProbe.cs")
        company(exe.parent/"DirectorStudio_Data","Director Studio","GazeTen"+os.urandom(4).hex())
        (out/"私有进程.txt").write_text(str(exe),"utf8")
    exercise(exe,out)
