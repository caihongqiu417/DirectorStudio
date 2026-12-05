"""读正式作品，烘焙每帧手和靴的最终网格。测表面分离的上下界以及两脚到摄影棚地面的距离。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import struct
import subprocess
import tempfile

import numpy as np
from scipy.spatial import cKDTree, ConvexHull


HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
EVIDENCE=ROOT/"Evidence/GuardTakeFinal"
OUT=EVIDENCE/"Skin"


def capture():
    qa=runpy.run_path(str(HERE.parent/"PoseTiming/verify.py"))
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="GuardSkin06-") as temp:
        player=qa["private_player"](ROOT/"Build/Windows/DirectorStudio.exe",Path(temp),Path("D:/ProgramFiles/Unity6.2/Editor/Data"),HERE/"GuardSkinProbe.cs")
        env=dict(os.environ,GUARD_SKIN_DIR=str(OUT))
        subprocess.run([player,"-batchmode","-force-d3d11","-logFile",OUT/"player.log",EVIDENCE/"近身防守.director"],env=env,cwd=player.parent,timeout=600,check=True)


def read_frames():
    with (OUT/"skin.dat").open("rb") as f:
        def integer():return struct.unpack("<i",f.read(4))[0]
        def vectors(count):return np.frombuffer(f.read(12*count),"<f4").reshape(count,3)
        frames=integer();actors=[]
        for _ in range(2):
            patches=[]
            for _ in range(integer()):
                region,count,indices=integer(),integer(),integer()
                faces=np.frombuffer(f.read(4*indices),"<i4")
                patches.append((region,count,np.unique(faces)))
            actors.append(patches)
        for frame in range(frames):
            meshes=[];bones=[]
            for patches in actors:
                bones.append(vectors(4))
                regions=[[],[],[],[]]
                for region,count,indices in patches:regions[region].append(vectors(count)[indices])
                meshes.append([np.concatenate(region).astype(float) for region in regions])
            yield frame,bones,meshes
        assert f.read(1)==b""


def hand_bounds(a,b):
    # 两片可见表面的最短距离最多等于最近一对顶点的距离。在任一单位轴上的正分离距离是下界。
    distances,index=cKDTree(b).query(a)
    nearest=int(np.argmin(distances))
    delta=b[index[nearest]]-a[nearest]
    a=a[ConvexHull(a).vertices];b=b[ConvexHull(b).vertices]
    axes=np.vstack((np.eye(3),b.mean(0)-a.mean(0),delta))
    axes=axes/np.maximum(np.linalg.norm(axes,axis=1,keepdims=True),1e-15)
    pa,pb=a@axes.T,b@axes.T
    gap=max(0,float(np.max(np.maximum(pb.min(0)-pa.max(0),pa.min(0)-pb.max(0)))))
    return [round(gap*100,3),round(float(distances[nearest])*100,3)]


def measure():
    p=json.loads((EVIDENCE/"近身防守.director").read_text("utf-8-sig"))
    data=json.loads((EVIDENCE/"after/poses.json").read_text("utf-8-sig"))
    library=ROOT/"Assets/StreamingAssets/Examples/Motions"
    source=next(e for e in json.loads((library/"combat.json").read_text("utf8"))["moves"] if e["role"]=="cmuBoxing")
    pos,_=runpy.run_path(str(HERE.parent/"PairedMotion/source_hands.py"))["read_world_joints"](library/(source["motion"]["asset"][4:]+".bvh"))
    fraction=np.clip((np.arange(p["duration"])-data["start"])/(data["end"]-data["start"]),0,1)
    times=source["firstSample"]+fraction*(source["lastSample"]-source["firstSample"])
    toes=[]
    for side in ("Left","Right"):
        low=np.min([pos[side+k][:,1] for k in ("Foot","ToeBase","ToeBase_tip")],axis=0)*5.6444
        toes.append(np.interp(times,np.arange(low.size),low))
    toes=np.stack(toes,axis=1);toes-=toes.min()
    rows=[]
    for frame,bones,meshes in read_frames():
        stageFeet=[[round(float(foot[:,1].min())*100,3) for foot in a[:2]] for a in meshes]
        gaps={s+t:hand_bounds(meshes[0][i+2],meshes[1][j+2])
              for i,s in enumerate(("L","R")) for j,t in enumerate(("L","R"))}
        rows.append(dict(frame=frame,soleMinimumCm=stageFeet,
                         sourceToeRelativeMinimumCm=np.round(toes[frame],3).tolist(),
                         wristsCm=(np.round(np.array(bones)[:,2:]*100,3)).tolist(),skinGapCm=gaps))
    report=dict(fps=data["fps"],actors=[a["name"] for a in p["actors"]],insideGuardFrame=data["passes"][0]["impact"],
                coordinates="world; studio floor top y=0; actor then [left,right]; hand gap from Sintel to Einar [lower,upper] in cm",
                source="CMU 13_17 (215–365); bilateral lowest ankle/toe/base/tip height relative to the lowest sample in the selected window",
                frames=rows)
    (OUT/"蒙皮脚底与双手.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),"utf8")
    for f in (0,4,8,10,12,15,17,18,19,20,23,26,29,32,34,39):
        print(f,rows[f]["soleMinimumCm"],rows[f]["sourceToeRelativeMinimumCm"],rows[f]["skinGapCm"])


if __name__=="__main__":
    options=argparse.ArgumentParser()
    options.add_argument("--measure-only",action="store_true")
    if not options.parse_args().measure_only:capture()
    measure()
