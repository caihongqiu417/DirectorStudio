"""Keep both hands and object separated over the whole recovery window."""
from experiment import local,run,load,write,sys,doc
from separate import assess
from metrics import delta,identity


def refine(seed, label):
    source=seed/(label+".directorpack")
    cue,=doc(source)["handoffs"]
    times=list(range(cue["frame"],cue["carryEnd"]))
    initial=load(seed/(label+".metrics.json"))
    cases=[dict(initial[0]["trial"],ticks=times)]
    choices=[x for x in initial if "key" in x["trial"] and
             not x["rows"][0]["pairs"] and not x["rows"][0]["bodyPairs"]]
    # Keep the three smallest changes to the receiving palm.
    for candidate in sorted(choices,key=lambda x:x["rows"][0]["palmMm"])[:3]:
        for weight in (.5,.65,.8,1):
            q=candidate["trial"]
            cases.append(dict(q,ticks=times,tag=q["tag"]+"-"+str(weight),key=dict(q["key"],weight=weight)))
    out=local(sys.argv[2]) if len(sys.argv)>2 else run(local(load(seed/"run.json")["engine"]),"withdraw",{label:(source,cases)})
    assess(out,label)
    rows=load(out/(label+".metrics.json"))
    states=iter(load(out/(label+".states.json"))["states"])
    who=cue["receiver"]+"."+cue["receiverHand"]
    summary=[]
    for record in rows:
        trajectory=[next(states)["row"] for _ in times]
        hands=[next(h for h in frame["hands"] if identity(h)==who) for frame in trajectory]
        steps=[delta(a,b)[who] for a,b in zip(trajectory,trajectory[1:])]
        peak={k:max(row[k] for row in steps) for k in steps[0]}
        summary.append(dict(trial=record["trial"],peaks=peak,maxBend=max(h["bend"] for h in hands),
               crossings=sum(x["pairs"]+x["bodyPairs"] for x in record["rows"]),
               minGap=min(x["gapMm"] if x["gapMm"]!=None else 5 for x in record["rows"]),
               changeMm=max(x["palmMm"] for x in record["rows"])))
    write(out/(label+".windows.json"),summary)
    for item in summary:
        print(item["trial"]["tag"],item["crossings"],round(item["minGap"],3),
              *(round(v,2) for v in item["peaks"].values()),round(item["maxBend"],2))


if __name__=="__main__":
    seed=local(sys.argv[1])
    for trial in seed.glob("early*.directorpack"):refine(seed,trial.stem)
