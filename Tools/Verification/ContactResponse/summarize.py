"""从世界骨点复测受力幅度、支撑腿及反向拖动，每列与同一文件中准备动作的结果比较。"""
import json,sys
from pathlib import Path
import numpy as np

base=Path(sys.argv[1]).resolve()
folder=base/"分层对照"
actors=[]
for name in ("before-Einar","after-Einar","after-Sintel"):
    study=json.loads((folder/name/"study.json").read_text("utf8"))
    samples={s["name"]:s for s in study["cases"]}
    points={key:np.array([[[v[k] for k in "xyz"] for v in f["positions"]] for f in sample["frames"]]) for key,sample in samples.items()}
    neutral=points["prepared"];stats=[]
    for key,sample in samples.items():
        offset=np.array([0,0,2]) if key.startswith("miss") else 0
        gap=np.linalg.norm(points[key]-neutral-offset,axis=-1)*100
        after=gap[10:29].max(axis=0)
        stats.append(dict(case=key,result=sample["kind"],frame=sample["hit"],preContactWristCM=round(float(gap[7:9,4].max()),4),
                    pelvisCM=round(float(after[0]),4),wristCM=round(float(after[4]),4),feetCM=np.round(after[[6,7]],4).tolist(),
                    seekMM=sample["rewindMM"],seekDegrees=sample["rewindDegrees"]))
    delayed=np.linalg.norm(points["near1.0"]-points["delayed"],axis=-1).max(axis=0)*100
    if name.startswith("after"):
        wanted="Block" if name.endswith("Einar") else "Hit"
        rows={r["case"]:r for r in stats}
        for key in ("0.0","0.5","1.0"):
            assert rows["near"+key]["result"]==wanted and rows["near"+key]["preContactWristCM"]<.01
            assert rows["miss"+key]["result"]=="Miss" and rows["miss"+key]["wristCM"]<.01
        assert rows["near0.0"]["wristCM"]<.01<rows["near0.5"]["wristCM"]<rows["near1.0"]["wristCM"]
        assert max(rows["upper"]["feetCM"]+[rows["upper"]["pelvisCM"]])<.01
        assert delayed[4]>.1 and delayed[[0,6,7]].max()<.01
        assert all(r["seekMM"]<.01 and r["seekDegrees"]<.1 for r in stats)
    actors.append(dict(run=name,bones=study["bones"],cases=stats,threeFrameShoulderDelayCM=np.round(delayed,4).tolist()))
out=base/"交付";out.mkdir(exist_ok=True)
(out/"接触与落空实测.json").write_text(json.dumps(actors,ensure_ascii=False,indent=2),"utf8")
