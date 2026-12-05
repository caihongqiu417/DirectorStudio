"""复核另两只手掠过握持时的实际几何，包含金属、橡胶和手套。"""
import argparse
from itertools import combinations
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

import numpy as np
import verify


def measure(file,frames):
    skin=verify.skin
    with file.open("rb") as stream:
        hands=[skin.read_hand(stream) for _ in range(4)]
        faces=[skin.merged_faces(hand) for hand in hands]
        materials=[np.concatenate([np.repeat(name,len(fs)) for name,_,fs in hand]) for hand in hands]
        assert skin.read_int(stream)==len(frames)
        rows=[]
        for frame in frames:
            vertices=[np.concatenate(skin.read_pose(stream,hand)) for hand in hands]
            pairs=[]
            for a,b in combinations(range(4),2):
                va,vb=vertices[a],vertices[b]
                if ((va.min(0)>vb.max(0))|(vb.min(0)>va.max(0))).any():
                    continue
                hits=verify.intersect_other(va,faces[a],vb,faces[b],detect_only=True,first_only=False)[0]
                if len(hits):
                    mapped=np.stack([materials[a][hits[:,0]],materials[b][hits[:,1]]],axis=1)
                    unique,counts=np.unique(mapped,axis=0,return_counts=True)
                    tri_a=va[np.unique(faces[a][hits[:,0]])]
                    tri_b=vb[np.unique(faces[b][hits[:,1]])]
                    low=np.maximum(tri_a.min(0),tri_b.min(0))
                    high=np.minimum(tri_a.max(0),tri_b.max(0))
                    pairs.append(dict(hands=[a,b],pairs=len(hits),
                                      overlapBoundsWorldM=[low.round(4).tolist(),high.round(4).tolist()],
                                      materials=[dict(parts=q.tolist(),pairs=int(n)) for q,n in zip(unique,counts)]))
            bounds=[[v.min(0).round(4).tolist(),v.max(0).round(4).tolist()] for v in vertices]
            rows.append(dict(frame=frame,handBoundsWorldM=bounds,crossings=pairs))
        assert not stream.read(1)
    return dict(order=["first actor right","first actor left","second actor right","second actor left"],
                regions=[dict(triangles=len(f),materials=np.unique(m).tolist()) for f,m in zip(faces,materials)],
                frames=rows)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("project",type=Path);p.add_argument("--frames",nargs="+",type=int)
    p.add_argument("--runtime-overlay",type=Path)
    p.add_argument("--expect-clear",action="store_true",help="镜头已经定稿时，任意双手三角面相交都让复查返回失败。")
    p.add_argument("--save-arm-study",action="store_true",help="保留网格及左上臂作者坐标系，供筛选局部姿势。")
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    a.out=a.out.resolve();a.out.mkdir(exist_ok=True,parents=True)
    doc=verify.read(a.project);frames=a.frames or list(range(doc["duration"]))
    with tempfile.TemporaryDirectory(prefix="DirectorFourHands-") as tmp:
        work=Path(tmp);player,sources=verify.skin.build_probe(work,None,a.runtime_overlay)
        mesh=work/"four.bin"
        basis=work/"arm.bin"
        env=dict(os.environ,PARTNER_OTHER_HANDS=str(mesh),PARTNER_SAMPLE_FRAMES=",".join(map(str,frames)),
                 PARTNER_LEFT_ARM_BASIS=str(basis) if a.save_arm_study else "")
        subprocess.run([player,"-batchmode","-nographics","-logFile",a.out/"player.log",a.project.resolve()],
                       env=env,cwd=player.parent,check=True,timeout=1800)
        result=measure(mesh,frames);result["sources"]=sources
        verify.save(a.out/"four-hands.json",result)
        if a.save_arm_study:
            shutil.copyfile(mesh,a.out/"four.bin");shutil.copyfile(basis,a.out/"arm.bin")
        crossed=[(r["frame"],[(x["hands"],x["pairs"]) for x in r["crossings"]]) for r in result["frames"] if r["crossings"]]
        print(crossed)
        if a.expect_clear and crossed:
            raise SystemExit(1)


if __name__=="__main__":
    main()
