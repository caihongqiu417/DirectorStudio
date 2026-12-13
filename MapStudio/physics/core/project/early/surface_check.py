"""Publish measured counts, preserving the tested physical archive's exact digest."""
import sys
from experiment import local,load,write,sha,doc

if __name__=="__main__":
    checked,audit=map(local,sys.argv[1:])
    assert load(checked/"run.json")["rewindChecked"]
    package,=list(checked.glob("early*-after.directorpack"))
    label=package.stem.split("-")[0]
    metrics=load(audit/(label+".json"))
    assert metrics["copy"]==sha(package)
    actual=load(checked/(package.stem+".states.json"))["states"]
    rows=[]
    for tick,(item,raw) in enumerate(zip(metrics["after"],actual,strict=True)):
        assert item["row"]["tick"]==raw["row"]["tick"]==tick
        assert item["row"]["position"]==raw["row"]["position"]
        assert len(item["handPairs"])==6 and len(item["skin"])==4
        pairs=sum(patch["pairs"] for patch in item["skin"].values())
        assert pairs==item["pairs"]
        rows.append(dict(tick=tick,pairs=pairs,handPairs=sum(item["handPairs"].values())))
    assert len(rows)==doc(package)["duration"]
    write(checked/"surface-check.json",dict(copy=metrics["copy"],rows=rows))
    print(metrics["copy"],len(rows),"frames",metrics["formerContacts"])
