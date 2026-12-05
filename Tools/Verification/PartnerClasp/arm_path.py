"""在同一组四手蒙皮上筛选左上臂绕行角度。最终采用的姿势仍要由工作台保存并直接 BakeMesh 复验。"""
import argparse
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
from four_hands import verify


def weight(frame):
    # 本次排演 F12 起、7 帧进入、6 帧保持、8 帧退出，与 ActorPoseKey.Envelope 相同。
    t=frame-12
    if t<0 or t>=21:return 0
    if t<7:u=t/7
    elif t<13:return 1
    else:u=1-(t-13+1)/8
    return u*u*(3-2*u)


def moving_hand(points,basis,degrees,amount):
    x,y,z=degrees
    # Unity Quaternion.Euler 先绕 Z、再绕 X、最后绕 Y。局部旋转按姿势权重球面插值。
    delta=Rotation.from_euler("zxy",[z,x,y],degrees=True)
    turn=np.eye(4);turn[:3,:3]=Rotation.from_rotvec(delta.as_rotvec()*amount).as_matrix()
    matrix=basis@turn@np.linalg.inv(basis)
    return points@matrix[:3,:3].T+matrix[:3,3]


def cropped(vertices,faces,low,high):
    tri=vertices[faces]
    chosen=((tri.max(1)>=low)&(tri.min(1)<=high)).all(1)
    select=faces[chosen]
    if not len(select):return None
    indices,local=np.unique(select,return_inverse=True)
    return vertices[indices],local.reshape(-1,3)


def hit_count(va,fa,vb,fb):
    low=np.maximum(va.min(0),vb.min(0));high=np.minimum(va.max(0),vb.max(0))
    if np.any(low>high):return 0
    a=cropped(va,fa,low,high);b=cropped(vb,fb,low,high)
    if a is None or b is None:return 0
    return len(verify.intersect_other(*a,*b,detect_only=True,first_only=False)[0])


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder",type=Path)
    p.add_argument("--angles",type=float,nargs=3,action="append",required=True)
    args=p.parse_args()
    skin=verify.skin;info=verify.read(args.folder/"four-hands.json")
    bases=np.fromfile(args.folder/"arm.bin",dtype="<f4").astype("d").reshape(-1,4,4)
    results=[dict(degrees=a,hits=[],crossingFrames=0,facePairs=0) for a in args.angles]
    with (args.folder/"four.bin").open("rb") as stream:
        hands=[skin.read_hand(stream) for _ in range(4)];faces=[skin.merged_faces(h) for h in hands]
        assert skin.read_int(stream)==len(bases)==len(info["frames"])
        for index,row in enumerate(info["frames"]):
            frame=row["frame"];points=[np.concatenate(skin.read_pose(stream,h)) for h in hands]
            for result in results:
                moved=moving_hand(points[1],bases[index],result["degrees"],weight(frame))
                pairs=[hit_count(moved,faces[1],points[other],faces[other]) for other in (0,2,3)]
                if sum(pairs):
                    result["hits"].append([frame,*pairs]);result["crossingFrames"]+=1;result["facePairs"]+=sum(pairs)
    ordered=sorted(results,key=lambda x:(x["crossingFrames"],x["facePairs"],np.linalg.norm(x["degrees"])))
    verify.save(args.folder/"angle-study.json",ordered)
    print([(x["degrees"],x["crossingFrames"],x["facePairs"]) for x in ordered],flush=True)


if __name__=="__main__":
    main()
