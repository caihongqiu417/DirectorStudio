"""Read one immutable run and write separate candidate tracks."""
from inspect_skin import out,root,read_case,skin,load,transform,pairs,faces,np
from project_contact import directions,contact_branch,smooth
from tempfile import mkdtemp
from pathlib import Path
from time import perf_counter
import json
import sys


def save(folder,name,data):
    with (folder/name).open("x",encoding="utf8") as f:
        json.dump(data,f,ensure_ascii=False,allow_nan=False,indent=2)


def solve(test,config,dest):
    seq,order,active,grip,tri = read_case(test)
    source = seq["original"]
    rays = directions(config["hemisphere"])
    radius = config["radiusMm"]/1000
    branches,misses = [],[]
    start = perf_counter()
    for t,parts,vertices in skin(test,order):
        if not source[t]["solver"]:
            branches.append((None,None))
            continue
        prop = transform(tri,source[t])
        hands = [faces(p,v)[0] for p,v in zip(parts,vertices)]
        branch = contact_branch(hands,prop,pairs,rays,radius,config["spacingMm"]/1000)
        if branch[0] is None:
            misses.append(t)
        branches.append(branch)
        if branch[0] is None or np.any(branch[0]):
            print(test["index"],t,"no seed" if branch[0] is None else
                  np.round(branch[0]*1000,3),"mm",flush=True)
    smoothed = smooth(branches,test["fps"],config["seconds"],radius,config["spacingMm"]/1000)
    assert np.linalg.norm(smoothed,axis=1).max()<=radius+1e-10
    offsets = [dict(tick=t,seed=None if b[0] is None else b[0].tolist(),
                    offset=smoothed[t].tolist()) for t,b in enumerate(branches)]
    report = dict(index=test["index"],name=test["source"]["name"],fps=test["fps"],
                  rejected=misses,seconds=perf_counter()-start,offsets=offsets)
    save(dest,str(test["index"])+"-correction.json",report)
    print(report["name"],"unresolved",misses,"seconds",report["seconds"],flush=True)


if __name__=="__main__":
    settings = dict(hemisphere=128,radiusMm=2.,spacingMm=.035,seconds=.085)
    if len(sys.argv)>2:
        patch = json.loads(sys.argv[2])
        if not isinstance(patch,dict) or set(patch)-set(settings):
            raise ValueError("Unknown solver option")
        settings.update(patch)
    if not all(type(v) in (float,int) and np.isfinite(v) and v>0 for v in settings.values()):
        raise ValueError("Settings must be finite and positive")
    if type(settings["hemisphere"]) is not int or settings["spacingMm"]>settings["radiusMm"]:
        raise ValueError("Invalid ray count or spacing")
    if any(not (out/(str(t["index"])+"-skin.json")).exists() for t in load(out/"report.json")["tests"]):
        raise ValueError("Run inspect_skin.py on the baseline first")
    dest = Path(mkdtemp(dir=root,prefix="solve-"))
    print(dest,flush=True)
    save(dest,"solver.json",dict(source=out.name,settings=settings))
    for test in load(out/"report.json")["tests"]:
        solve(test,settings,dest)
