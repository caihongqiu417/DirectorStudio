"""Reproject package triangles into the archived skin poses, on one CPU."""
import os
import sys
from pathlib import Path
from collections import Counter

sys.dont_write_bytecode = True
os.environ["OPENBLAS_NUM_THREADS"] = os.environ["OMP_NUM_THREADS"] = "1"
root = (Path.home()/"Documents/ZaojingReview/CinePhysics-1213/core/handoff").resolve()
out = (root/sys.argv[1]).resolve()
if out.parent != root or not out.name.startswith("run-"):
    raise ValueError("Expected a handoff run directory")
os.environ["MAP_DIST"] = str(out)
os.environ["TEMP"] = os.environ["TMP"] = str(root/"tmp")
sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"grasp"))
from readback import topology, integer, poses, SOURCE, load, write, closest, np, R
from clearance import faces, pairs, narrow, cKDTree, norm2, measure


def read_case(test):
    index = str(test["index"])
    geo = load(out/(index+"-geometry.json"))
    seq = {k:load(out/(index+"-"+k+".frames.json")) for k in
           ("reference","original","moved","preview") if k in test["variants"]}
    assert seq
    order = geo["order"]
    hands = [test["cue"][k] for k in ("giver","receiver")]
    active = [order.index(h["actor"]+" "+h["hand"][0].upper()) for h in hands]
    anchors = {a["id"]:a["local"] for a in geo["anchors"]}
    grip = np.array([anchors[h["anchor"]] for h in hands])*geo["scale"]
    primitives = geo["primitives"]
    tri = np.concatenate([np.array(p["vertices"]).reshape(-1,3)[
        np.array(p["triangles"]).reshape(-1,3)] for p in primitives])
    return seq, order, active, grip, tri*geo["scale"]


def skin(test, order):
    with (SOURCE/(test["source"]["name"]+"-四手.bin")).open("rb") as f:
        parts = [topology(f) for _ in order]
        assert integer(f) == test["length"]
        for t in range(test["length"]):
            vertices = [[v*[-1,1,1] for v in poses(f,h)] for h in parts]
            yield t,parts,vertices
        assert not f.read(1)


def transform(points, frame):
    return points @ R.from_quat(frame["rotation"]).as_matrix().T + frame["position"]


def palm(parts,points,target):
    patches = []
    fingers = []
    for (name,roles,index),v in zip(parts,points):
        tri = v[index[(roles[index]==0).all(axis=1)]]
        if len(tri):
            patches.append((float(np.linalg.norm(closest(target,tri)-target)),name))
        keep = roles>0
        if keep.any():
            distance = np.linalg.norm(v[keep]-target,axis=1)
            i = distance.argmin()
            fingers.append((float(distance[i]),name,int((roles[keep][i]+2)//3)))
    a,material = min(patches)
    b,other,digit = min(fingers)
    return dict(padMm=round(1000*a,5),padMaterial=material,
                fingerVertexMm=round(1000*b,5),fingerMaterial=other,digit=digit)


def surface(hand,prop,distance=False):
    # A sampled vertex pair supplies a conservative distance bound. Use
    # exact tri/tri tests for every candidate, including shifted props.
    tri,material = hand
    bound = 1e-8
    if distance:
        bound += cKDTree(tri.reshape(-1,3)).query(prop.reshape(-1,3),workers=1)[0].min()
    delta = np.maximum(0,np.maximum(tri.min(1)-prop.max((0,1)),prop.min((0,1))-tri.max(1)))
    valid = np.flatnonzero(norm2(delta)<=bound**2)
    counts = Counter()
    best = np.inf
    nearest = None
    if len(valid):
        for i,j in pairs(tri[valid],prop,bound):
            i = valid[i]
            sq,cross = narrow(tri[i],prop[j])
            counts.update(str(label) for label in material[i[cross]])
            if sq.min()<best:
                best = sq.min()
                nearest = str(material[i[sq.argmin()]])
    result = dict(pairs=sum(counts.values()),materials=dict(counts))
    if distance:
        assert best<=bound**2
        result.update(minimumMm=round(1000*float(np.sqrt(best)),5),nearest=nearest)
    return result


def audit(test):
    seq,order,active,grip,tri = read_case(test)
    name = test["source"]["name"]
    previous = load(SOURCE/"四手与道具三角面.json")[name]
    assert previous["order"]==order
    tick = test["cue"]["tick"]
    rows = []
    for t,parts,vertices in skin(test,order):
        cache = [faces(h,v) for h,v in zip(parts,vertices)]
        archived = previous["frames"][t]
        row = dict(tick=t,variants={})
        if abs(tick-t)<=1:
            row["handToHand"] = measure(cache[active[0]],cache[active[1]],archived["performingHands"])
        for key,frames in seq.items():
            prop = transform(tri,frames[t])
            distances = [surface(hand,prop,tick==t) for hand in cache]
            if key=="reference":
                archive = [s["trianglePairs"] for s in archived["handObject"]]
                assert [s["pairs"] for s in distances]==archive,(t,distances,archive)
            pads = [palm(parts[i],vertices[i],p) for i,p in zip(active,transform(grip,frames[t]))]
            row["variants"][key] = dict(handToObject=distances,palmToGrip=pads)
        rows.append(row)
        if t in (tick,0,12,36,51):
            print(name,t,[(key,[s["pairs"] for s in state["handToObject"]])
                          for key,state in row["variants"].items()],flush=True)
    return dict(name=name,order=order,active=active,rows=rows)


if __name__=="__main__":
    report = load(out/"report.json")
    for item in report["tests"]:
        write(str(item["index"])+"-skin.json",audit(item))
