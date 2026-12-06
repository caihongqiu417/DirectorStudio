"""用手排的两条身体动作和走位复做收势，并核对独立复开的作品。"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
import zipfile


HERE=Path(__file__).resolve().parent
def read(path):return json.loads(path.read_text("utf-8-sig"))


def displacement(frames,field):
    points=[(f[field]["x"],f[field]["z"]) for f in frames]
    return round(100*max(math.dist(a,b) for a in points for b in points),4)


def measure(folder):
    measurements={}
    for take in ("baseline","standing","bodyOnly","live53","next-43-580","final78","reopened54"):
        path=folder/(take+".json")
        if not path.exists() and take=="bodyOnly":path=folder/"continue46.json"
        trial=read(path);frames=trial["frames"]
        detail={"kind":trial["kind"],"contactFrame":trial["hit"],"rewindAnkleMM":trial["reverseMM"]}
        for a,b in ((38,44),(45,49),(49,53),(52,55),(53,57),(58,62)):
            if b>=len(frames):continue
            span=frames[a:b+1]
            values={k:displacement(span,k) for k in ("sourceL","sourceToeL","sourceHip","patchL","patchR","hip","route")}
            for side in "LR":
                heights=[100*r["low"+side] for r in span]
                values["soleHeight"+side+"CM"]=[round(min(heights),4),round(max(heights),4)]
            detail[f"{a}-{b}"]=values
        measurements[take]=detail
    before=read(folder/"baseline.json")["frames"];after=read(folder/"reopened54.json")["frames"]
    extended=read(folder/"final78.json")["frames"]
    def max_mm(a,b):
        fields=("hip","kneeL","kneeR","ankleL","ankleR","patchL","patchR")
        return max(1000*math.dist([l[n][s] for s in "xyz"],[r[n][s] for s in "xyz"])
                   for l,r in zip(a,b) for n in fields)
    # 鞋底顶点组以 F38 的真实接地点选取，两次编排的首帧可能选中不同顶点。
    # 所以前34帧只比较无歧义的骨骼；从同一最终工程解包后，连鞋底选区也必须一致。
    same=max(math.dist([a[n][k] for k in "xyz"],[b[n][k] for k in "xyz"])*1000 for a,b in
             zip(before[:35],after[:35]) for n in ("hip","chest","kneeL","kneeR","ankleL","ankleR"))
    reopened=max_mm(extended[:54],after)
    assert same<.01 and reopened<.01
    assert measurements["baseline"]["contactFrame"]==measurements["reopened54"]["contactFrame"]==9
    assert measurements["baseline"]["kind"]==measurements["reopened54"]["kind"]=="Block"
    assert measurements["reopened54"]["38-44"]["patchL"]<5 and measurements["reopened54"]["45-49"]["patchL"]<3
    result={"unit":"centimeters, world horizontal ranges","before34MaxMM":same,"reopenMaxMM":reopened,
            "attackLayerWeights":{str(f):before[f]["weight"] for f in (34,38,40,42,44,46)},
            "takes":measurements}
    package=folder/"出手接戒备.directorpack"
    with zipfile.ZipFile(package) as archive:
        names=archive.namelist()
        assert len([s for s in names if s.startswith("Models/") and s.endswith(".glb")])==2
        assert len([s for s in names if s.startswith("Motions/") and s.endswith(".bvh")])==2
    result["packageSHA256"]=hashlib.sha256(package.read_bytes()).hexdigest()
    (folder/"收势复核.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n","utf8")


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--repo",type=Path);cli.add_argument("--player",type=Path)
    cli.add_argument("--input",type=Path,help="08号的54帧补走位工程，旁边应有 Models、Motions 和 Credits")
    cli.add_argument("--out",required=True,type=Path);cli.add_argument("--measure-only",action="store_true")
    cli.add_argument("--revision",default="15724c0")
    cli.add_argument("--unity-data",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    args=cli.parse_args();out=args.out.resolve()
    if args.measure_only:measure(out);return
    if not all((args.input,args.player,args.repo)):cli.error("请输入 --input、--player、--repo")
    dest=out/"input";dest.mkdir(parents=True,exist_ok=True)
    for key in ("Models","Motions","Credits"):
        target=dest/key;target.mkdir(exist_ok=True)
        for file in (args.input.parent/key).iterdir():
            local=target/file.name
            if not local.exists():
                try:os.link(file,local)
                except OSError:shutil.copyfile(file,local)
    shutil.copyfile(args.input,dest/"source.director")
    harness=runpy.run_path(str(args.repo/"Tools/Verification/PoseTiming/verify.py"))
    with tempfile.TemporaryDirectory(prefix="recovery-studio-") as work:
        exe=harness["private_player"](args.player.resolve(),Path(work),args.unity_data,HERE/"RecoveryProbe.cs",revision=args.revision)
        subprocess.run([exe,"-batchmode","-force-d3d11","-screen-width","640","-screen-height","360","-logFile",out/"recovery.log"],
            cwd=exe.parent,env=dict(os.environ,RECOVERY_OUT=str(out)),check=True,timeout=900)
    measure(out)


if __name__=="__main__":main()
