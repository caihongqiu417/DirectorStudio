"""Re-open post-exchange variants. All supports, both hands and prop are judged separately."""
import sys
from experiment import local,load,write,folder,doc,sha
from metrics import read_capture,delta,identity,integer,surface,gap,mm
from audit import series,verify_tail


def inspect(run,label):
    a,b=label+"-before",label+"-after"
    paths=[run/(x+".directorpack") for x in (a,b)]
    before,after=map(doc,paths)
    cue,=before["handoffs"]
    actor=next(actor for actor in after["actors"] if actor["id"]==cue["receiver"])
    key=actor["poses"].pop()
    assert after==before
    assert key["start"]>cue["frame"]
    assert key["start"]+key["fadeIn"]+key["hold"]+key["fadeOut"]<=cue["carryEnd"]
    cases=[]
    for name in (a,b):
        (_,data),=list(read_capture(run,name))
        cases.append(data)
        print(name,sum(x["pairs"] for x in data),sum(sum(x["handPairs"].values()) for x in data),flush=True)
    assert len(cases[0])==len(cases[1])==before["duration"]
    who=cue["receiver"]+"."+cue["receiverHand"]
    partner=cue["giver"]+"."+cue["giverHand"]
    names=[identity(h) for h in cases[0][0]["row"]["hands"]]
    receiver=names.index(who)
    giver=names.index(partner)
    changes=[]
    contact=[]
    with (run/(b+".bin")).open("rb") as file:
        for n,(base,trial) in enumerate(zip(*cases)):
            assert integer(file)==n
            skin=[surface(file) for i in range(5)]
            assert trial["pairs"]==0 and not sum(trial["handPairs"].values())
            if sum(base["handPairs"].values()):
                contact.append(dict(tick=n,**gap(skin[giver],skin[receiver],.02)))
            all_changes=delta(base["row"],trial["row"])
            assert base["give"]==trial["give"]
            assert base["shoulders"]==trial["shoulders"]
            for i in range(len(names)):
                if i!=receiver:
                    assert base["elbows"][i]==trial["elbows"][i]
                    assert base["row"]["hands"][i]==trial["row"]["hands"][i]
            for attr in base["row"]:
                if attr!="hands":assert base["row"][attr]==trial["row"][attr]
            if base["row"]!=trial["row"] or base["elbows"]!=trial["elbows"]:
                assert cue["frame"]<n<cue["carryEnd"]-1
                changes.append(dict(tick=n,elbowMm=mm(base["elbows"][receiver],trial["elbows"][receiver]),**all_changes[who]))
    return dict(source=sha(paths[0]),copy=sha(paths[1]),hand=who,pose=key,changes=changes,formerContacts=contact,
        propAndThreeOtherHandsExact=True,rewindExact=True,releaseTailMeshDeltaMm=verify_tail(
            run/(a+".bin"),run/(b+".bin"),cue["carryEnd"]-1,before["duration"]),
        before=cases[0],after=cases[1],receiverBefore=series(cases[0],receiver),receiverAfter=series(cases[1],receiver))


if __name__=="__main__":
    run=local(sys.argv[1])
    assert load(run/"run.json")["rewindChecked"]
    out=folder("lateaudit")
    print(out,flush=True)
    for source in run.glob("early*-before.bin"):
        label=source.stem.split("-")[0]
        write(out/(label+".json"),inspect(run,label))
