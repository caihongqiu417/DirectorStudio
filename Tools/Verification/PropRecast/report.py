"""将两个版本的全段几何与同一组工程的原速复拍读数整理为可逐帧查询的文件。"""
import argparse
import json
from pathlib import Path


def load(path):
    return json.loads(path.read_text("utf-8-sig"))


def summarize(directory):
    shapes=load(directory/"四手与道具三角面.json")
    motion=load(directory/"道具逐帧运动汇总.json")
    result=dict(sources=shapes["sources"],takes={})
    for take in motion:
        name=take["prop"]
        geometry=shapes[name]
        rows=geometry["frames"]
        assert [r["frame"] for r in rows]==list(range(52))
        touches=[r["frame"] for r in rows if r["performingHands"]["trianglePairs"]]
        props=[r["frame"] for r in rows if any(h["trianglePairs"] for h in r["handObject"])]
        result["takes"][name]=dict(motion=take,performingHandCrossingFrames=touches,
            anyHandObjectCrossingFrames=props,order=geometry["order"],frames=rows)
    return result


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("formal",type=Path);p.add_argument("candidate",type=Path)
    p.add_argument("--output",type=Path,default=Path(__file__).with_name("逐帧交接复核.json"))
    a=p.parse_args()
    report=dict(fps=24,frames=52,transferFrame=24,formal=summarize(a.formal),candidate=summarize(a.candidate))
    for key,path in [("sourceControls",a.formal/"收手对照汇总.json"),("candidateRelease",a.formal/"收手候选汇总.json"),
                     ("giverTorso",a.candidate/"递出者躯干.json")]:
        if path.is_file():report[key]=load(path)
    a.output.write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")
