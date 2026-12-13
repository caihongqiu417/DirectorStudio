"""Refine the least disruptive solved axis over the whole fade window."""
from itertools import groupby
import sys
from experiment import load, run, local
from metrics import evaluate


def seed_cost(case):
    p=case["rows"][0]
    d=case["task"]["key"]["joints"][0]["degrees"].values()
    return p["wristDeg"]+.2*p["propMm"]+.1*sum(abs(x) for x in d)+.05*p["give"]


def refine(records,baseline):
    trials=[]
    for i,group in groupby(records,key=lambda x:x["task"]["group"]):
        cases=list(group)
        valid=[x for x in cases if not x["rows"][0]["pairs"] and
               (x["rows"][0]["gapMm"] or 0)>=.15 and x["rows"][0]["wristDeg"]<=15]
        if not valid:raise ValueError("No feasible wrist sample")
        best=min(valid,key=seed_cost)
        key=best["task"]["key"]
        length=key["fadeIn"]+key["hold"]+key["fadeOut"]
        ticks=list(range(max(0,key["start"]-1),min(len(baseline),key["start"]+length+1)))
        trials.append(dict(**{**cases[0]["task"],"ticks":ticks}))
        for level in (.45,.55,.65,.8,1.):
            trial=best["task"]
            trials.append(dict(trial,tag=trial["tag"]+"-"+str(level),ticks=ticks,
                               key=dict(key,weight=level)))
    return trials


if __name__=="__main__":
    seed=local(sys.argv[1])
    cases=load(seed/"measures.json")
    engine=local(load(seed/"run.json")["engine"])
    tasks={}
    for label,results in cases.items():
        file=seed/(label+".directorpack")
        from experiment import doc
        tests=refine(results,range(doc(file)["duration"]))
        tasks[label]=(file,tests)
    folder=run(engine,"refine",tasks)
    evaluate(folder)
