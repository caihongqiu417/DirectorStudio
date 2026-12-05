import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile
from urllib.request import urlopen


def fixture(repo,base,out):
    p=json.loads((base/"近身防守.director").read_text("utf-8-sig"))
    for folder in ("Models","Motions"):
        where=out/folder;where.mkdir(exist_ok=True)
        for file in (base/folder).iterdir():
            if not (where/file.name).is_file():os.link(file,where/file.name)
    raw=out/"13_11.bvh"
    if not raw.exists():
        url="https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/09a07f54f3bbb58797325f009282d0b2048a2871/data/013/13_11.bvh"
        with urlopen(url,timeout=30) as source:raw.write_bytes(source.read())
    digest=hashlib.sha256(raw.read_bytes()).hexdigest()
    assert digest=="52ce2d122aab299d0abed89dcb202be6cc431cb42fc038b3efd3169ce52a0f79"
    target=out/"Motions"/(digest+".bvh")
    if not target.exists():os.link(raw,target)
    take="bvh:"+digest
    walk=json.loads((repo/"Assets/StreamingAssets/Locomotion/catalog.json").read_text("utf8"))["motions"]
    library=repo/"Assets/StreamingAssets/Examples/Motions"
    stock=json.loads((library/"combat.json").read_text("utf8"))["moves"]
    for motion in walk:
        target=out/"Motions"/(motion["asset"][4:]+".bvh")
        if not target.exists():os.link(repo/"Assets/StreamingAssets/Locomotion"/motion["file"],target)
    p["combatCues"]=[]
    for role in ("pullA","pullB"):
        m=next(e["motion"] for e in stock if e["role"]==role)
        target=out/"Motions"/(m["asset"][4:]+".bvh")
        if not target.exists():os.link(library/target.name,target)
        p["importedMotions"].append(m)
    p["importedMotions"]+=walk
    (out/"支撑与遮罩.director").write_text(json.dumps(p,ensure_ascii=False),"utf8")
    p["importedMotions"]=[dict(name="CMU 13_11 · forward jump",asset=take,credit="CMU Graphics Lab, NSF EIA-0196217; BVH Bruce Hahne",joints=[dict(semantic="Neck",source="Neck1")])]
    d=raw.read_text("ascii");last=int(re.search(r"Frames:\s*(\d+)",d).group(1))-1
    dt=float(re.search(r"Frame Time:\s*([\d.]+)",d).group(1));length=1+math.ceil((last-1)*dt*p["fps"]-.0001)
    p["duration"]=length;p["combatCues"]=[];p["title"]="CMU 13_11 向前跳"
    a=p["actors"][0];p["actors"]=[a];a["path"]=[];a["yaw"]=90;a["actions"]=[dict(start=0,clip=take,length=length,blend=0,speed=1,sourceSeconds=dt,trimSourceEnd=True,sourceEndSeconds=last*dt)]
    p["importedCast"]=[c for c in p["importedCast"] if c["asset"]==a["asset"]]
    path=out/"真实跳跃.director";path.write_text(json.dumps(p,ensure_ascii=False),"utf8");return path


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("label")
    parser.add_argument("--revision",help="指定历史提交以复测当时的运行时")
    args=parser.parse_args();here=Path(__file__).resolve().parent
    repo=here.parents[2];base=repo/"Evidence/GuardTakeFinal";out=base/"Candidate";out.mkdir(exist_ok=True)
    jump=fixture(repo,base,out);folder=out/args.label;folder.mkdir(exist_ok=True)
    qa=runpy.run_path(str(repo/"Tools/Verification/PoseTiming/verify.py"))
    unity=Path("D:/ProgramFiles/Unity6.2/Editor/Data")
    with tempfile.TemporaryDirectory(prefix="CastFootCandidate-") as temp:
        exe=qa["private_player"](repo/"Build/Windows/DirectorStudio.exe",Path(temp),unity,here/"FootHeightProbe.cs",revision=args.revision)
        env=dict(os.environ,FOOT_HEIGHT_OUTPUT=str(folder),FOOT_HEIGHT_COMBAT=str(base/"近身防守.director"),FOOT_HEIGHT_JUMP=str(jump),
                 FOOT_HEIGHT_MASK=str(out/"支撑与遮罩.director"))
        subprocess.run([exe,"-batchmode","-force-d3d11","-screen-width","768","-screen-height","432","-logFile",folder/"player.log"],env=env,cwd=exe.parent,timeout=600,check=True)
