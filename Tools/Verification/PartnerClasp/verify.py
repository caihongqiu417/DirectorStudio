"""用同一站位、机位和动捕复测玩家调节的双方握力。与旧版的局部指形按同一帧比较。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile

import igl
from igl.copyleft.cgal import intersect_other
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "PartnerGripRetake"))
import skin_crossings as skin

EXAMPLE = skin.ROOT / "Assets/StreamingAssets/Examples/MotionPartnerContact.director"


def read(path):
    return json.loads(path.read_text("utf-8-sig"))


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), "utf8")


def angles(a, b):
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    b = b / np.linalg.norm(b, axis=-1, keepdims=True)
    return np.degrees(2 * np.arccos(np.clip(abs((a * b).sum(axis=-1)), 0, 1)))


def phalanx_clearances(vertices, faces, labels, opposing, other_faces, crosses):
    # 每个面的主骨取三个顶点的中位标签。每一节均包含在皮肤上能看到的指腹和指背。
    roles=np.sort(labels[faces],axis=1)[:,1]
    digit_faces=roles>0
    tri=vertices[faces[digit_faces]]
    step=.0015
    quadrature=runpy.run_path(str(skin.SURFACE.with_name("measure.py")))["quadrature"]
    points,_,index,_=quadrature(tri,step)
    distances=np.sqrt(igl.point_mesh_squared_distance(points,opposing,other_faces)[0])*1000
    groups=roles[digit_faces][index]
    crossed=set(roles[crosses]) if len(crosses) else set()
    result=[]
    for label in range(1,16):
        upper=distances[groups==label].min()
        # 每个采样子三角的最长边 <=1.5mm，任一点距重心 <=1mm。相交面给出精确零距离。
        lo=0 if label in crossed else max(0,np.floor((upper-step*1000*2/3)*1000)/1000)
        hi=0 if label in crossed else np.ceil(upper*1000)/1000
        result.append([float(lo),float(hi)])
    return [result[i:i+3] for i in range(0,15,3)]


def inspect_geometry(path, selection=None, detail_frames=(), only_detail=False):
    """两侧实际指末节区域的顶点到对手整手三角面的最小距离是上界。相交另按精确三角面对统计。"""
    rows = []
    previous_wrists=None
    previous_frame=None
    with path.open("rb") as stream:
        hands = [skin.read_hand(stream), skin.read_hand(stream)]
        roles = [np.concatenate([r for _, r, _ in hand[:-1]]) for hand in hands]
        faces = [skin.merged_faces(hand[:-1]) for hand in hands]
        stream.read(24)  # 两只掌垫的重心坐标
        count=skin.read_int(stream)
        frames=selection if selection else range(count)
        assert len(frames)==count
        for frame in frames:
            joints=np.frombuffer(stream.read(6*7*4),"<f4").reshape(2,3,7)
            wrists=joints[:,0,3:].astype("d")
            turn=angles(wrists,previous_wrists).round(3).tolist() if previous_frame==frame-1 else None
            previous_wrists,previous_frame=wrists,frame
            stream.read(2*24)  # 运行时与参考掌垫标记
            pose = [skin.read_pose(stream, hand) for hand in hands]
            if only_detail and frame not in detail_frames:
                continue
            hand_vertices = [np.concatenate(meshes[:-1]) for meshes in pose]
            v, w = hand_vertices
            hits = intersect_other(v, faces[0], w, faces[1], detect_only=True, first_only=False)[0]
            gaps = []
            finger_gaps = []
            wrist_bends = []
            for own in range(2):
                other = 1-own
                squared = igl.point_mesh_squared_distance(hand_vertices[own], hand_vertices[other], faces[other])[0]
                # 指末节为 3、6、9、12、15。将每指分别记下，避免一处指尖碰到便当成整手握好。
                gaps.append([round(float(np.sqrt(squared[roles[own] == 3*(digit+1)].min())*1000), 3)
                             for digit in range(5)])
                finger_gaps.append([float(np.ceil(np.sqrt(squared[(roles[own] > 3*digit) &
                                              (roles[own] <= 3*digit+3)].min())*1e6)/1000) for digit in range(5)])
                # 腕朝肘折回时，即使指尖都贴上对方，负重动作也无法成立。用画面中四根指根交叉检查掌长方向。
                wrist,elbow=joints[own,:2,:3]
                forearm=wrist-elbow
                bend=[]
                for role in (4,7,10,13):
                    proximal=hand_vertices[own][roles[own]==role]
                    near=np.linalg.norm(proximal-wrist,axis=1).argsort()[:max(1,len(proximal)//10)]
                    axis=proximal[near].mean(0)-wrist
                    cos=np.dot(axis,forearm)/(np.linalg.norm(axis)*np.linalg.norm(forearm))
                    bend.append(round(float(np.degrees(np.arccos(np.clip(cos,-1,1)))),3))
                wrist_bends.append(bend)
            span = [[round(float(np.linalg.norm(hand_vertices[side][roles[side] == 3*(d+1)].mean(0)
                                                  -pose[side][-1].mean(0))*1000),3) for d in range(5)] for side in range(2)]
            crossed_digits = [sorted({skin.role_name(role) for role in np.unique(roles[side][faces[side][hits[:,side]]])})
                              for side in range(2)] if len(hits) else []
            rows.append(dict(frame=frame, crossingFacePairs=len(hits), crossingRegions=crossed_digits,
                             distalSkinGapUpperMm=gaps, fingerSkinGapUpperMm=finger_gaps, distalCentroidToOwnPalmMm=span,
                             wristToProximalSkinDegrees=wrist_bends, wristWorldTurnDegPerFrame=turn))
            if frame in detail_frames:
                rows[-1]["phalanxSurfaceGapBoundsMm"]=[
                    phalanx_clearances(hand_vertices[s],faces[s],roles[s],hand_vertices[1-s],faces[1-s],hits[:,s])
                    for s in range(2)]
        if stream.read(1):
            raise ValueError("未读完的双手网格数据")
    return rows


def hand_regions(path):
    with path.open("rb") as stream:
        hands = [skin.read_hand(stream), skin.read_hand(stream)]
    return [dict(triangles=sum(len(faces) for _,_,faces in hand[:-1]),
                 materials=[name for name,_,_ in hand[:-1]]) for hand in hands]


def capture(args):
    folder = args.out.resolve()
    folder.mkdir(parents=True, exist_ok=True)
    document = read(args.project)
    save(folder/"project.director", document)
    cues = document["contacts"]
    if len(cues) != 1 or [cues[0][k] for k in ("hand","targetHand")] != ["Right","Right"]:
        raise ValueError("本次对照须为两位演员的双右手接触")
    with tempfile.TemporaryDirectory(prefix="DirectorClasp-") as temporary:
        work = Path(temporary)
        project = work / "take"
        project.mkdir()
        shutil.copyfile(folder/"project.director", project/"project.director")
        for directory in ("Motions","Models"):
            src = args.project.parent/directory
            if src.exists():
                shutil.copytree(src, project/directory)
        output, fingers = work/"hands.bin", work/"fingers.bin"
        player, sources = skin.build_probe(work, args.revision, args.runtime_overlay)
        for name in ("ActorContact.cs","ActorTerrainFeet.cs","StagePlayback.cs"):
            sources[name]=hashlib.sha256((work/"frozen/Assets/Runtime"/name).read_bytes()).hexdigest()
        command = [player,"-batchmode","-nographics","-logFile",folder/"player.log",project/"project.director"]
        selected=args.frames or list(range(document["duration"]))
        subprocess.run(command, cwd=player.parent, check=True, timeout=1200,
                       env=dict(os.environ, PARTNER_HANDS="" if args.replay_only else str(output), PARTNER_FINGERS=str(fingers),
                                PARTNER_SAMPLE_FRAMES=",".join(map(str,selected))))
        rotation = np.fromfile(fingers,dtype="<f4",offset=4).astype("d").reshape(2,len(selected),2,5,3,4)
        if args.keep_mesh:
            shutil.copyfile(output,folder/"mesh.bin")
        reverse_error = angles(rotation[0],rotation[1,::-1])
        index,actor,digit,joint=map(int,np.unravel_index(reverse_error.argmax(),reverse_error.shape))
        if args.replay_only:
            peak=dict(frame=selected[index],actor=actor,digit=digit,joint=joint,maxDeg=float(reverse_error.max()))
            save(folder/"rewind.json",dict(peak=peak,framePeaksDeg=reverse_error.max(axis=(1,2,3)).round(6).tolist()))
            print(peak,flush=True)
            return
        np.save(folder/"local-rotations.npy",rotation[0])
        print("Player completed; measuring triangle pairs",flush=True)
        frames = inspect_geometry(output,selected,args.detail_frames)
        crossed = [r["frame"] for r in frames if r["crossingFacePairs"]]
        header = dict(fps=document["fps"], cue=cues[0], actors=[a["name"] for a in document["actors"]],
                      actorOrder="director actors array; digits thumb,index,middle,ring,little",
                      handRegions=hand_regions(output),
                      regionRule="All worn materials. At least half the skin weights of each corner belong to wrist or descendants. The dominant rendered bone classifies distal vertices.",
                      probeAssemblySha256=hashlib.sha256((player.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll").read_bytes()).hexdigest(),
                      source=sources, gitRevision=args.revision, projectSha256=hashlib.sha256((folder/"project.director").read_bytes()).hexdigest(),
                      maxReverseLocalRotationDeg=round(float(reverse_error.max()),5),
                      largestReverseDifference=dict(frame=selected[index],actor=actor,digit=digit,joint=joint),
                      crossingFrames=crossed)
        save(folder/"hands.json",dict(**header,frames=frames))
        print("crossing frames:",crossed,"max reverse degrees:",header["maxReverseLocalRotationDeg"],flush=True)


def compare(args):
    cases = [read(d/"hands.json") for d in (args.support,args.clasp)]
    a,b = [np.load(d/"local-rotations.npy") for d in (args.support,args.clasp)]
    delta = angles(a,b)
    doc = [read(d/"project.director") for d in (args.support,args.clasp)]
    for key in ("actors","shots","fps","duration","stage"):
        if doc[0][key] != doc[1][key]:
            raise ValueError(f"两份工程的 {key} 不同")
    allowed = {"partnerGrip","targetGrip","partnerLoad","loadDelay","gripRoll"}
    if any({k:v for k,v in d["contacts"][0].items() if k not in allowed} !=
           {k:v for k,v in doc[0]["contacts"][0].items() if k not in allowed} for d in doc):
        raise ValueError("接触目标或时机发生变化")
    cue = cases[1]["cue"]
    held = slice(cue["start"]+cue["fadeIn"],cue["start"]+cue["fadeIn"]+cue["hold"])
    peak_joint = delta.max(axis=3)
    last = peak_joint[-1]
    result = dict(actors=cases[1]["actors"], maxReverseDeg=[x["maxReverseLocalRotationDeg"] for x in cases],
                  crossingFrames=[x["crossingFrames"] for x in cases],
                  meanHeldDigitPeakDeltaDeg=peak_joint[held].mean(axis=2).mean(axis=0).round(3).tolist(),
                  heldMedianPerDigitDeg=np.median(peak_joint[held],axis=0).round(3).tolist(),
                  lastPerDigitDeg=last.round(3).tolist(),
                  frames=[dict(frame=i,perDigitMaxJointDeltaDeg=r.round(3).tolist()) for i,r in enumerate(peak_joint)])
    held_rows=cases[1]["frames"][held]
    if all("wristToProximalSkinDegrees" in r for r in held_rows):
        bends=np.array([r["wristToProximalSkinDegrees"] for r in held_rows])[:,:,1]
        result["medianHeldWristBendDeg"]=np.median(bends,axis=0).round(2).tolist()
        result["maxHeldWristBendDeg"]=bends.max(axis=0).round(2).tolist()
    turns=[r["wristWorldTurnDegPerFrame"] for r in held_rows if r.get("wristWorldTurnDegPerFrame") is not None]
    if turns:
        result["maxHeldWristTurnDegPerFrame"]=np.max(turns,axis=0).round(2).tolist()
    if all("fingerSkinGapUpperMm" in r for r in held_rows):
        gaps=np.array([r["fingerSkinGapUpperMm"] for r in held_rows])
        result["heldFramesWithAllDigitsWithin2mm"]=int((gaps.max(axis=(1,2))<=2).sum())
        result["minDigitsWithin3mmPerHand"]=((gaps<=3).sum(axis=2).min(axis=0)).tolist()
    save(args.out,result)
    print(json.dumps({k:v for k,v in result.items() if k!="frames"},ensure_ascii=False))
    assert max(result["maxReverseDeg"]) < .1
    assert not any(result["crossingFrames"])
    assert delta[:cue["start"]+1].max() < .1
    if "medianHeldWristBendDeg" in result:
        assert max(result["medianHeldWristBendDeg"]) < 90,("此牵引镜头保持期间掌长方向折回前臂",result["medianHeldWristBendDeg"])
    if "maxHeldWristTurnDegPerFrame" in result:
        assert max(result["maxHeldWristTurnDegPerFrame"]) < 90,("此牵引在相邻帧突然翻掌",result["maxHeldWristTurnDegPerFrame"])
    if cue["fadeOut"] and cue["start"]+cue["fadeIn"]+cue["hold"]+cue["fadeOut"]<=len(delta):
        assert last.max() < .1
    for actor, field in enumerate(("partnerGrip","targetGrip")):
        if cue.get(field,0) > 0:
            # 已贴住网格的手指应停住。另查真实表面有几根指头靠近；仅转动指骨不能证明扣到对手。
            assert np.median(peak_joint[held,actor,1:],axis=0).max() > 5
            for r in cases[1]["frames"]:
                if r["frame"] not in range(held.start,held.stop) or "phalanxSurfaceGapBoundsMm" not in r:
                    continue
                closest=[min(bounds[1] for bounds in digit) for digit in r["phalanxSurfaceGapBoundsMm"][actor]]
                assert sum(gap <= 3 for gap in closest) >= 2,(r["frame"],actor,closest)


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    modes=p.add_subparsers(dest="mode",required=True)
    capture_parser=modes.add_parser("capture")
    capture_parser.add_argument("--project",type=Path,default=EXAMPLE)
    capture_parser.add_argument("--revision",help="冻结的 Git 版本。省略时使用当前源代码。")
    capture_parser.add_argument("--runtime-overlay",type=Path,help="复核单独归档的运行时修订，不改当前工作树。")
    capture_parser.add_argument("--out",type=Path,required=True)
    capture_parser.add_argument("--frames",type=int,nargs="+",help="只跳到所选帧测量。完整复拍时省略。")
    capture_parser.add_argument("--detail-frames",type=int,nargs="+",default=[36,56,74],help="逐指节三角面计算最近距离区间。")
    capture_parser.add_argument("--keep-mesh",action="store_true",help="保留原始蒙皮供交叉复测或重新取样。")
    capture_parser.add_argument("--replay-only",action="store_true",help="只跑正向和反向骨骼评估，定位跳帧差异。")
    compare_parser=modes.add_parser("compare")
    compare_parser.add_argument("--support",type=Path,required=True)
    compare_parser.add_argument("--clasp",type=Path,required=True)
    compare_parser.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    (capture if args.mode=="capture" else compare)(args)
