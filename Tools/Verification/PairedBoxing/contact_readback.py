"""从工作台刚保存的同期双人表演逐帧读取手、脚和髋，换位后复查碰撞和粒子。"""
import argparse
import copy
import json
import os
from pathlib import Path
import subprocess

import numpy as np


def load(file):
    return json.loads(file.read_text("utf-8-sig"))


def run_case(exe,folder,name,document):
    scene=folder/(name+".director")
    scene.write_text(json.dumps(document,ensure_ascii=False),"utf-8")
    reading=folder/(name+"-骨骼.json")
    subprocess.run([exe,"-batchmode","-force-d3d11","-job-worker-count","2","-logFile",folder/(name+".log"),scene],
                   cwd=exe.parent,env=dict(os.environ,DIRECTOR_QA_ACTOR_CONTACT=str(reading)),check=True,timeout=600)
    return load(reading)


def compare(original,overlay):
    assert len(original["frames"])==len(overlay["frames"])==41 and original["fps"]==overlay["fps"]==24
    def samples(doc,key,keys):
        return np.array([[[v[k] for k in keys] for v in f[key]] for f in doc["frames"]])
    positions=samples(overlay,"position","xyz")-samples(original,"position","xyz")
    rotations=samples(overlay,"rotation","xyzw")-samples(original,"rotation","xyzw")
    result=overlay["frames"][-1]
    return dict(maxMM=float(np.linalg.norm(positions,axis=-1).max()*1000),
                maxQuaternionComponent=float(np.abs(rotations).max()),result=result["outcome"],impact=result["impact"],
                effectsAfterContact=max(f["effects"] for f in overlay["frames"][result["impact"]+1:]),
                actorCount=positions.shape[1]//len(overlay["joints"]),joints=overlay["joints"],frames=len(overlay["frames"]))


def verify(exe,folder):
    base=load(folder/"baseline.director")
    authored=load(folder/"保留原动作.director")
    assert authored["actors"]==base["actors"] and authored["shots"]==base["shots"]
    reports={}
    # 原录制中的避开位置，以及同一走位平移后的近、远两个站位。
    for label,dx,dz in [("原录制",0,0),("靠近",-.22,-.50),("远离",2,0)]:
        with_contact=authored if label=="原录制" else load(folder/(label+"-工作台走位.director"))
        without_contact=copy.deepcopy(with_contact)
        without_contact["combatCues"]=[]
        raw=run_case(exe,folder,label+"-原动作",without_contact)
        directed=run_case(exe,folder,label+"-含交锋",with_contact)
        reports[label]=dict(offsetMetres=[dx,0,dz],**compare(raw,directed))
        print(label,reports[label],flush=True)
        (folder/"现场验证.json").write_text(json.dumps(reports,ensure_ascii=False,indent=2),"utf-8")
    assert all(r["maxMM"]==0 and r["maxQuaternionComponent"]==0 for r in reports.values())
    assert reports["靠近"]["result"] in ("Hit","Block") and reports["靠近"]["effectsAfterContact"]>0
    assert reports["远离"]["result"]=="Miss" and reports["远离"]["effectsAfterContact"]==0


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("exe",type=Path);p.add_argument("folder",type=Path)
    a=p.parse_args();verify(a.exe.resolve(),a.folder.resolve())
