"""逐独立版本读取真实髋、股、膝、踝与最终蒙皮；可在同一版本比较原工程和选了收势的工程。"""
import argparse
import json
import math
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile


HERE=Path(__file__).resolve().parent
def read(path):return json.loads(path.read_text("utf-8-sig"))
def xyz(row,k):return tuple(row[k][i] for i in "xyz")
def planar(row,k):return tuple(row[k][i] for i in "xz")
def travel(rows,k):return 100*max(math.dist(planar(a,k),planar(b,k)) for a in rows for b in rows)
def knee(r,side):
    a,b,c=[xyz(r,n+side) for n in ("thigh","knee","ankle")]
    u=[x-y for x,y in zip(a,b)];v=[x-y for x,y in zip(c,b)]
    return math.degrees(math.acos(max(-1,min(1,sum(x*y for x,y in zip(u,v))/(math.hypot(*u)*math.hypot(*v))))))


def analyze(out):
    docs=[read(out/(n+".json")) for n in ("source","出手接戒备","出手接戒备-78")]
    hands=read(out/"手部三角相交.json")
    result={}
    for trial in docs:
        name=trial["name"];samples=trial["frames"]
        obj={"kind":trial["kind"],"contactFrame":trial["hit"],"contactSurface":trial["surface"],"contactM":trial["contact"],"rewindMM":trial["reverseMM"]}
        if name in hands:obj["handTriangleDistanceCM"]={f["frame"]:f["distanceCM"] for f in hands[name]}
        for a,b in ((34,46),(38,44),(45,49),(49,53),(52,55),(53,57),(58,62)):
            if b>=len(samples):continue
            rows=samples[a:b+1]
            win={k+"CM":round(travel(rows,k),4) for k in ("patchL","patchR","hip","route","kneeL","kneeR")}
            for side in "LR":
                angles=[knee(r,side) for r in rows];y=[r["low"+side]*100 for r in rows]
                win[side+"KneePeakStepDeg"]=round(max(abs(j-i) for i,j in zip(angles,angles[1:])),4)
                win[side+"ShoeMinMaxYCM"]=[round(min(y),4),round(max(y),4)]
            obj[f"{a}-{b}"]=win
        result[name]=obj
    before,after,extended=(d["frames"] for d in docs)
    def delta(a,b,names):
        return max(1000*math.dist(xyz(l,k),xyz(r,k)) for l,r in zip(a,b) for k in names)
    result["before34MaxMM"]=delta(before[:35],after[:35],("hip","kneeL","kneeR","ankleL","ankleR","route"))
    result["afterAndExtended54MaxMM"]=delta(after,extended[:54],("hip","kneeL","kneeR","ankleL","ankleR","route","patchL","patchR"))
    (out/"同版收势对照.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n","utf8")
    return result


def main():
    q=argparse.ArgumentParser(description=__doc__);q.add_argument("--out",required=True,type=Path);q.add_argument("--analyze-only",action="store_true")
    q.add_argument("--repo",type=Path);q.add_argument("--player",type=Path);q.add_argument("--revision")
    q.add_argument("--input-dir",type=Path,help="含 source.director、出手接戒备.director、出手接戒备-78.director 及其素材的目录")
    q.add_argument("--unity-data",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    args=q.parse_args();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    if args.analyze_only:analyze(out);return
    if not all((args.repo,args.player,args.revision,args.input_dir)):q.error("需要 --repo、--player、--revision 和 --input-dir")
    h=runpy.run_path(str(args.repo/"Tools/Verification/PoseTiming/verify.py"))
    with tempfile.TemporaryDirectory(prefix="recovery-compare-") as tmp:
        exe=h["private_player"](args.player.resolve(),Path(tmp),args.unity_data,HERE/"RecoveryProbe.cs",revision=args.revision)
        subprocess.run([exe,"-batchmode","-force-d3d11","-logFile",out/"release.log"],cwd=exe.parent,
          env=dict(os.environ,RECOVERY_OUT=str(out),RECOVERY_COMPARE=str(args.input_dir.resolve())),check=True,timeout=900)
    runs=[]
    for name in ("source","出手接戒备"):
        d=read(out/(name+".json"));runs.append(dict(label=name,kind=d["kind"],hit=d["hit"],point=d["contact"]))
    (out/"量测.json").write_text(json.dumps({"passes":runs},ensure_ascii=False),"utf8")
    shutil.copyfile(HERE.parent/"fcl_check.py",out/"fcl_check.py")
    subprocess.run(["py","-3.13","-X","utf8",out/"fcl_check.py"],check=True);analyze(out)


if __name__=="__main__":main()
