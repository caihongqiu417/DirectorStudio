"""只读 BVH 的局部 OFFSET，测一个可向导演提示颈段重合的确定情形。"""
import argparse
import copy
import json
import math
from pathlib import Path


def hierarchy(file):
    bones=[]
    ancestors=[]
    pending=None
    for line in file.read_text("ascii").split("MOTION",1)[0].splitlines():
        words=line.split()
        if not words:
            continue
        if words[0] in ("JOINT","ROOT"):
            pending=len(bones)
            bones.append(dict(name=words[1],parent=ancestors[-1] if ancestors else None))
        elif words[0]=="End":
            pending=None
        elif words[0]=="{":
            ancestors.append(pending)
        elif words[0]=="}":
            ancestors.pop()
        elif words[0]=="OFFSET" and ancestors[-1] is not None:
            bones[ancestors[-1]]["offset"]=[float(s) for s in words[1:4]]
    return bones


def check(bones, manual=False):
    def find(role):
        hits=[i for i,b in enumerate(bones) if b["name"].split(":")[-1].casefold()==role]
        return hits[0] if len(hits)==1 else None
    neck,head=find("neck"),find("head")
    if manual or neck is None or head is None:
        return dict(candidate=None,reason="现有手选优先，或名称不能唯一认定。")
    if any(bones[neck]["offset"]):
        return dict(candidate=None,reason="名称识别的颈有独立位置。",neckOffset=bones[neck]["offset"])
    chest=bones[neck]["parent"]
    if chest is None or bones[chest]["name"].split(":")[-1].casefold() not in ("chest","chest2","spine1","upperchest"):
        return dict(candidate=None,reason="未确认颈与胸椎在同一位置。")
    children=[i for i,b in enumerate(bones) if b["parent"]==neck]
    if len(children)!=1 or bones[head]["parent"]!=children[0]:
        return dict(candidate=None,reason="头颈之间没有唯一的中间关节。")
    candidate=children[0]
    first,second=bones[candidate]["offset"],bones[head]["offset"]
    if any(not math.isfinite(v) for v in [*first,*second]) or sum(a*b for a,b in zip(first,second))<=0:
        return dict(candidate=None,reason="缺少两段非零且同向延伸的颈头骨段。")
    return dict(candidate=bones[candidate]["name"],chest=bones[chest]["name"],neck=bones[neck]["name"],neckOffset=bones[neck]["offset"],
                toCandidate=first,candidateDistance=math.hypot(*first),toHead=second,headDistance=math.hypot(*second),
                reason="当前颈与胸椎重合，其通向头的唯一中间关节具有长度，可预览此候选。")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cmu",type=Path);parser.add_argument("other",type=Path);parser.add_argument("result",type=Path)
    args=parser.parse_args()
    source=hierarchy(args.cmu);control=hierarchy(args.other)
    ambiguous=copy.deepcopy(source)
    neck=next(i for i,b in enumerate(source) if b["name"]=="Neck")
    ambiguous.append(dict(name="额外控制轴",parent=neck,offset=[0,1,0]))
    cases=dict(cmu=check(source),independent=check(control),alreadyEdited=check(source,True),branchedSynthetic=check(ambiguous))
    assert cases["cmu"]["candidate"]=="Neck1" and all(cases[k]["candidate"] is None for k in ("independent","alreadyEdited","branchedSynthetic"))
    args.result.write_text(json.dumps(cases,ensure_ascii=False,indent=2),"utf8")
