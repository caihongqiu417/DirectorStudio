"""Independent skin and motion audit for a solved clip. No SAT code imported."""
from inspect_skin import root,out,skin,load,read_case,faces,palm,surface,transform,np,SOURCE,R
from readback import vec,quat
import hashlib
import sys
import json


def read_solution():
    dest = (root/sys.argv[2]).resolve()
    if dest.parent!=root or not dest.name.startswith("solve-"):
        raise ValueError("Expected a separate solve directory")
    info = load(dest/"solver.json")
    assert info["source"]==out.name
    return dest,info["settings"]


def motion(values):
    return [dict(peakMm=float(np.linalg.norm(a,axis=1).max()),
                 rmsMm=float(np.sqrt(np.mean(np.sum(a*a,axis=1)))))
            for i in range(3) if len(a:=np.diff(values,n=i,axis=0)*1000)]


def wrist(raw,order):
    # Some archives contain full joint telemetry for only one take and wrist.
    # Require matching world-space prop pose and a unique nearby palm.
    output = [{} for _ in raw]
    prior = {}
    for s in load(SOURCE/"收手对照.json")["rows"]:
        t = s["frame"]
        if s["mode"]!="原交接" or t>=len(raw):
            continue
        row = raw[t]
        if np.linalg.norm(row["body"]["position"]-vec(s["prop"])*[-1,1,1])>1e-6:
            continue
        matches = []
        for actor in row["actors"]:
            for side,h in actor["hands"].items():
                if np.linalg.norm(h["palm"]-vec(s["palm"])*[-1,1,1])<.04:
                    matches.append((actor["id"]+" "+side[0].upper(),h))
        if len(matches)!=1:
            continue
        key,h = matches[0]
        assert key in order
        q = quat(s["wristRotation"])
        r = quat(s["elbowRotation"]).inv()*q
        d = (vec(s["wrist"])-vec(s["elbow"]))*[-1,1,1]
        f = h["fingers"]["middle"][0]-vec(s["wrist"])*[-1,1,1]
        bend = float(np.degrees(np.arccos(np.clip(d@f/np.linalg.norm(d)/np.linalg.norm(f),-1,1))))
        data = dict(bendProxy=bend)
        if key in prior and prior[key][0]==t-1:
            _,a,b = prior[key]
            data.update(world=float(np.degrees((q*a.inv()).magnitude())),
                        relative=float(np.degrees((r*b.inv()).magnitude())))
        output[t][key] = data
        prior[key] = t,q,r
    return output


def check(test,settings,dest,raw):
    ix = str(test["index"])
    seq,order,active,grips,tri = read_case(test)
    dynamic = seq["original"]
    correction = load(dest/(ix+"-correction.json"))
    delta = np.array([e["offset"] for e in correction["offsets"]])
    seeds = np.array([e["seed"] or [0.,0.,0.] for e in correction["offsets"]])
    assert np.max(np.linalg.norm(delta,axis=1))<=settings["radiusMm"]/1000+1e-9
    patched = [{**frame,"position":(frame["position"]+d).tolist()}
               for frame,d in zip(dynamic,delta)]
    old = load(out/(ix+"-skin.json"))["rows"]
    actual = wrist(raw,order)
    names = [test["cue"][k]["actor"] for k in ("giver","receiver")]
    counts = dict(reference=[],original=[],corrected=[])
    rows = []
    for t,parts,vertices in skin(test,order):
        assert patched[t]["rotation"]==dynamic[t]["rotation"]
        if not dynamic[t]["solver"] or t in correction["rejected"]:
            assert not np.any(delta[t])
        cache = [faces(h,v) for h,v in zip(parts,vertices)]
        roles = {a["id"]+" "+side[0].upper():h for a in raw[t]["actors"]
                 for side,h in a["hands"].items()}
        proxy = {}
        if t:
            for name,h in roles.items():
                q = R.from_quat(h["rotation"])*R.from_quat(last[name]["rotation"]).inv()
                proxy[name] = float(np.degrees(q.magnitude()))
        last = roles
        row = dict(tick=t,wristDegrees=actual[t],palmTurnProxy=proxy,
                   handPairs=raw[t]["check"]["hands"]["trianglePairs"],
                   handGap=old[t].get("handToHand"),offset=delta[t].tolist(),
                   position=patched[t]["position"],rotation=patched[t]["rotation"],
                   owner=dynamic[t]["owner"])
        for key in ("reference","original"):
            row[key] = old[t]["variants"][key]
        target = transform(grips,patched[t])
        near = [palm(parts[i],vertices[i],p) for i,p in zip(active,target)]
        prop = transform(tri,patched[t])
        distances = [surface(hand,prop,t==test["cue"]["tick"]) for hand in cache]
        row["corrected"] = dict(handToObject=distances,palmToGrip=near)
        if row["owner"] in names:
            j = names.index(row["owner"])
            i = active[j]
            row["heldPadMm"] = [row[k]["palmToGrip"][j]["padMm"] for k in ("original","corrected")]
            # Exact owner-to-object minimum at every held frame.
            row["heldGapMm"] = []
            for key,pose in (("original",dynamic[t]),("corrected",patched[t])):
                stats = row[key]["handToObject"][i]
                if "minimumMm" not in stats:
                    stats = surface(cache[i],transform(tri,pose),True)
                row["heldGapMm"].append(stats["minimumMm"])
        for key,log in counts.items():
            log.append(sum(s["pairs"] for s in row[key]["handToObject"]))
        rows.append(row)
    crossed = {k:[i for i,n in enumerate(log) if n] for k,log in counts.items()}
    holding = [r for r in rows if "heldGapMm" in r]
    summary = dict(index=test["index"],name=test["source"]["name"],order=order,
                   crossed=crossed,pairs={k:sum(v) for k,v in counts.items()},
                   newFrames=sorted(set(crossed["corrected"])-set(crossed["reference"])),
                   worsened=[t for t,(a,b) in enumerate(zip(counts["original"],counts["corrected"])) if b>a],
                   maxHeldPadMm=np.max([r["heldPadMm"] for r in holding],0).tolist(),
                   maxHeldGapMm=np.max([r["heldGapMm"] for r in holding],0).tolist(),
                   seedMotion=motion(seeds),correctionMotion=motion(delta),
                   dynamicMotion=motion(np.array([f["position"] for f in dynamic])),
                   correctedMotion=motion(np.array([f["position"] for f in patched])),
                   wristSamples=sum(bool(r) for r in actual),rejected=correction["rejected"])
    # Never mark the full take as approved merely because a metric improved.
    summary["autoApprove"] = False
    with (dest/(ix+"-audit.json")).open("x",encoding="utf8") as f:
        json.dump(dict(summary=summary,rows=rows),f,ensure_ascii=False,allow_nan=False)
    print(summary,flush=True)
    return summary


if __name__=="__main__":
    dest,settings = read_solution()
    report = load(out/"report.json")
    archive = out/"baseline.json"
    if not archive.is_file():
        archive = root.parents[1]/"grasp/baseline.json"
    assert hashlib.sha256(archive.read_bytes()).hexdigest()==report["baselineSha256"]
    takes = load(archive)
    summaries = [check(test,settings,dest,takes[test["index"]]["rows"]) for test in report["tests"]]
    with (dest/"summary.json").open("x",encoding="utf8") as f:
        json.dump(summaries,f,ensure_ascii=False,allow_nan=False,indent=2)
