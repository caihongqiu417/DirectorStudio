"""Attach per-step impulse deltas to measurements only after exact trace validation."""
import argparse, tempfile
from pathlib import Path
from check import BASE, load, sha, write

def join(source,trace,checked):
    parent=BASE/"sub"
    work=Path(tempfile.mkdtemp(prefix="impulse-",dir=parent))
    summary=load(checked/"summary.json")
    out=dict(archive=source.name,trace=trace.name,checked=checked.name,cases={})
    for name,metrics in summary["cases"].items():
        path=source/(name+".json")
        if sha(path)!=metrics["inputSHA256"]:raise ValueError("Trial changed")
        trial=load(path)
        capture=load(trace/path.name)
        if capture["frames"]!=trial["frames"] or capture["hits"]!=trial["hits"]:raise ValueError("Trial not reproduced")
        if [{k:v for k,v in s.items() if k!="impulses"} for s in capture["subframes"]]!=trial["subframes"]:
            raise ValueError("Subframe not reproduced")
        rows=load(checked/(name+".steps.json"))
        index={(r["tick"],r["step"]):r for r in rows if not r.get("boundary",False)}
        positive=[]
        for s in capture["subframes"]:
            if not s["impulses"]:continue
            row=index[s["tick"],s["step"]]
            if row["steps"]!=s["steps"]:raise ValueError("Mismatched times")
            positive.append(dict(**{k:v for k,v in row.items() if k!="impulses"},impulses=s["impulses"]))
        first=positive[0] if positive else None
        item=dict(samples=len(trial["subframes"]),positive=positive,first=first,minimum=metrics["minimum"],
            frameMinimum=metrics["onFrames"],hitSteps=metrics["intersections"],
            peak=max(rows,key=lambda r:r["pairs"]),windows=metrics["impulseWindows"])
        out["cases"][name]=item
        print(name,"positive",len(positive),"first",[(first[k]) for k in ("tick","step","gapMm")] if first else None,
            "min",item["minimum"]["gapMm"],"frameMin",item["frameMinimum"]["gapMm"],
            "cross",len(item["hitSteps"]),"peak",[(item["peak"][k]) for k in ("tick","step","pairs")])
    write(work/"report.json",out)
    print(work)
    return work

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ["source","trace","checked"]:cli.add_argument(name)
    args=cli.parse_args()
    join(Path(args.source),BASE/"sub"/args.trace,BASE/"sub"/args.checked)
