"""同一 GLB 动作分别用普通名和带 bvh: 的源片名重开；另测缺少已引用 BVH 文件。"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import struct
import subprocess
import uuid

import numpy as np
from PIL import Image


def check(source, exe, out, phase):
    out.mkdir(parents=True,exist_ok=True)
    (out/"Models").mkdir(exist_ok=True)
    data=source.read_bytes()
    size=struct.unpack_from("<I",data,12)[0]
    document=json.loads(data[20:20+size])
    assert len(document["animations"])==1
    v=lambda x,y,z:dict(x=x,y=y,z=z)
    subject=str(uuid.uuid5(uuid.NAMESPACE_URL,sha256(data).hexdigest()))
    ids={};status={}
    for case in ("plain","prefix","neutral","missing"):
        name="取回蓝图" if case!="prefix" else "bvh:取回蓝图"
        document["animations"][0]["name"]=name
        text=json.dumps(document,separators=(",",":"),ensure_ascii=False).encode("utf8")
        text+=b" "*(-len(text)%4)
        tail=data[20+size:]
        binary=struct.pack("<4sIII4s",b"glTF",2,20+len(text)+len(tail),len(text),b"JSON")+text+tail
        digest=sha256(binary).hexdigest();asset="castglb:"+digest
        (out/"Models"/(digest+".glb")).write_bytes(binary)
        if case=="missing":
            name="bvh:"+sha256(b"intentionally absent source motion").hexdigest()
        cue=dict(start=11,length=35,blend=0,clip=name,sourceSeconds=0,speed=1)
        scene=dict(title=subject,fps=24,duration=48,canvasWidth=512,canvasHeight=384,
            actors=[dict(id=subject,name=subject,asset=asset,position=v(0,0,0),yaw=0,actions=[cue] if case!="neutral" else [])],
            importedCast=[dict(asset=asset,name=digest,scale=1,idle="(none)",walk="(none)",run="(none)")],
            shots=[dict(id="35118937-75da-4a07-9aa4-211b933b47c6",start=0,keys=[dict(frame=0,position=v(2,1.35,2.6),aim=v(0,.8,0),focal=39,focus=3.5,aperture=12)])])
        path=out/(case+".director");path.write_text(json.dumps(scene,ensure_ascii=False,indent=2),"utf-8")
        directory=out/phase;directory.mkdir(exist_ok=True)
        image=directory/(case+".png");log=directory/(case+".log")
        job=subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),"--pose-contours",str(path),str(image),
                            "--actor",subject,"--frame","25","--spacing","1"],cwd=exe.parent,timeout=120)
        status[case]=job.returncode
        if job.returncode==0:
            pixels=np.array(Image.open(image).convert("RGBA"));ids[case]=np.all(pixels==[244,246,239,255],axis=2)
    assert status["plain"]==status["neutral"]==0 and status["missing"]!=0,status
    diff=int(np.count_nonzero(ids["plain"]!=ids["neutral"]))
    assert diff>80,diff
    same=None
    if phase=="before":
        assert status["prefix"]!=0,status
    else:
        assert status["prefix"]==0,status
        same=int(np.count_nonzero(ids["plain"]!=ids["prefix"]))
        assert same==0,same
    result=dict(exitCodes=status,motionVsNeutralContour=diff,sameMotionDifferentName=same,sourceSha256=sha256(data).hexdigest(),
                assemblySha256=sha256((exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll").read_bytes()).hexdigest())
    (out/phase/"result.json").write_text(json.dumps(result,indent=2),"utf8")
    print(result)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source",type=Path);cli.add_argument("player",type=Path)
    cli.add_argument("out",type=Path);cli.add_argument("phase",choices=["before","after"])
    a=cli.parse_args();check(a.source.resolve(),a.player.resolve(),a.out.resolve(),a.phase)
