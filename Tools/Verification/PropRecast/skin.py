"""复查交接前后四只手的最终蒙皮与两件道具的可见三角面。使用既有手套和手指选区。"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import igl
from igl.copyleft.cgal import intersect_other
import numpy as np
from scipy.spatial.transform import Rotation

tool=Path(__file__).resolve().parent
sys.path.insert(0,str(tool.parent/"PartnerGripRetake"))
import skin_crossings as skin


def read_shape(path):
    with path.open("rb") as f:
        count,indices=np.fromfile(f,"<i4",count=2)
        vertices=np.fromfile(f,"<f4",count=count*3).astype("d").reshape(-1,3)
        faces=np.fromfile(f,"<i4",count=indices).astype("int64").reshape(-1,3)
        assert not f.read(1)
    return vertices,faces


def pair(a,fa,b,fb):
    pairs=intersect_other(a,fa,b,fb,detect_only=True,first_only=False)[0]
    distance=min(igl.point_mesh_squared_distance(a,b,fb)[0].min(),igl.point_mesh_squared_distance(b,a,fa)[0].min())
    return dict(trianglePairs=len(pairs),gapUpperBoundMm=round(1000*np.sqrt(distance),3))


def read_frames(stream,prop,prop_faces,take,frames):
    hands=[skin.read_hand(stream) for _ in range(4)]
    faces=[skin.merged_faces(h) for h in hands]
    assert skin.read_int(stream)==len(frames)
    rows=[]
    for frame in frames:
        sample=take["samples"][frame]
        xyz=sample["position"];q=sample["orientation"]
        object_points=Rotation.from_quat([q[k] for k in "xyzw"]).apply(prop)+[xyz[k] for k in "xyz"]
        vertices=[np.concatenate(skin.read_pose(stream,h)) for h in hands]
        selected=[0 if take["giverHand"]=="Right" else 1,2 if take["receiverHand"]=="Right" else 3]
        i,j=selected
        rows.append(dict(frame=frame,owner=sample["owner"],handObject=[pair(p,f,object_points,prop_faces) for p,f in zip(vertices,faces)],
                         performingHands=pair(vertices[i],faces[i],vertices[j],faces[j])))
    assert not stream.read(1)
    return dict(order=["Einar R","Einar L","Sintel R","Sintel L"],materials=[[part[0] for part in h] for h in hands],frames=rows)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=tool.parents[2]/"Evidence/PropRecast")
    parser.add_argument("--frames",type=int,nargs="+",default=[15,21,22,23,24,25,26,29,30,31,32,33,34,36,44])
    parser.add_argument("--read-poses",action="store_true",help="读取此目录已录的四手网格")
    parser.add_argument("--all-frames",action="store_true",help="逐帧检查两条完整表演")
    parser.add_argument("--revision",help="使用该 Git 版本的 Runtime 和 Art 代码构建测量程序")
    args=parser.parse_args();out=args.out.resolve()
    if args.all_frames:
        doc=json.loads((out/"罗盘.director").read_text("utf-8-sig"))
        args.frames=list(range(doc["duration"]))
    result={}
    with tempfile.TemporaryDirectory(prefix="PropRecastSkin-") as temp:
        work=Path(temp)
        if not args.read_poses:
            exe,sources=skin.build_probe(work,args.revision,None)
            (out/"蒙皮源码散列.json").write_text(json.dumps(sources),"utf8")
        sources=json.loads((out/"蒙皮源码散列.json").read_text("utf8"))
        for name in ("罗盘","青釉杯"):
            binary=out/(name+"-四手.bin")
            doc=json.loads((out/(name+".director")).read_text("utf-8-sig"))
            prop=next(p for p in doc["props"] if p["id"]==doc["handoffs"][0]["prop"])
            # 这两条定机位复拍使用单位比例；按局部点、实测旋转和平移复原实际物面。
            assert all(abs(v-1)<1e-6 for v in prop["scale"].values()) and not prop.get("motion")
            if args.read_poses:continue
            env=dict(os.environ,PARTNER_SAMPLE_FRAMES=",".join(map(str,args.frames)),PARTNER_OTHER_HANDS=str(binary))
            subprocess.run([exe,"-batchmode","-nographics","-logFile",out/(name+"-蒙皮.log"),out/(name+".director")],
                           cwd=exe.parent,env=env,check=True,timeout=1200)
        reports=json.loads((out/"现场读数.json").read_text("utf8"))
        for take in reports["takes"]:
            name=take["name"]
            binary=out/(name+"-四手.bin")
            prop,faces=read_shape(out/(name+"-三角面.bin"))
            with binary.open("rb") as stream:
                result[name]=read_frames(stream,prop,faces,take,args.frames)
        result["sources"]=sources
    (out/"四手与道具三角面.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),"utf8")


if __name__=="__main__":
    main()
