"""Audit only the new sender pose against final Unity glove, skin and prop meshes."""
from collections import Counter
import json
from pathlib import Path
import os
import sys
import struct
from run import OUT, write
from summary import check, degrees, delta, prop

folder = Path(sys.argv[1]).resolve()
if folder.parent != OUT or not folder.name.startswith(("read-","surface-")):
    raise ValueError("Use a private player run created with --inputs and --relax")
os.environ.update(TEMP=str(folder), TMP=str(folder), MAP_DIST=str(folder),
                  OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1", OMP_NUM_THREADS="1")
sys.path.insert(0, str(Path(__file__).resolve().parents[3]/"grasp"))
from clearance import np, pairs, narrow, cKDTree


def load(name):
    return json.loads((folder / (name+".json")).read_text("utf-8-sig"))


def number(stream):
    return struct.unpack("<i", stream.read(4))[0]


def parts(stream):
    triangles, labels = [], []
    for _ in range(number(stream)):
        name = stream.read(number(stream)).decode()
        count = number(stream)
        triangles.append(np.frombuffer(stream.read(count*36), "<f4").reshape(-1,3,3))
        labels.extend([name]*count)
    return np.vstack(triangles).astype(float), labels


def contact(hand, body, distances=True):
    a, labels = hand
    b, _ = body
    bounds = .020001 if distances else .0000001
    overlap = np.all((a.max(1)+bounds>=b.min((0,1))) & (a.min(1)-bounds<=b.max((0,1))),axis=1)
    selected = np.flatnonzero(overlap)
    if not len(selected):
        return set(), dict(intersections=0,materials={},gapMm=None,skinTriangles=len(a),propTriangles=len(b))
    # Only a close surface needs a distance. A 20 mm cap bounds far-away
    # work and does not discard any potentially intersecting triangle pair.
    upper = min(.020000001, cKDTree(a[selected].reshape(-1,3)).query(b.reshape(-1,3),workers=1)[0].min()+1e-8) if distances else 1e-8
    distance = np.inf
    crossing = set()
    for i,j in pairs(a[selected],b,upper):
        i = selected[i]
        gap, hit = narrow(a[i],b[j])
        distance = min(distance, gap.min())
        crossing.update((int(k),int(l)) for k,l in zip(i[hit],j[hit]))
    gap = float(np.sqrt(distance)*1000)
    return crossing, dict(intersections=len(crossing), materials=dict(Counter(labels[i] for i,j in crossing)),
                          gapMm=gap if gap<=20 else None,
                          skinTriangles=len(a), propTriangles=len(b))


def skin(label, begin, end, original):
    stats = []
    with (folder / (label+".bin")).open("rb") as f:
        for t in range(begin,end):
            assert number(f) == t
            hit, info = contact(parts(f),parts(f))
            if t not in original:
                original[t]=hit
            stats.append(dict(tick=t,newPairs=len(hit-original[t]),removedPairs=len(original[t]-hit),**info))
        assert not f.read(1)
    return stats


def inspect(label, reference, original):
    data = load(label)
    r = data["release"]
    first, end = r-1, min(data["duration"],r+7)
    forward = data["forward"]
    who = data["giver"]+"."+data["giverHand"]
    def giver(row):
        return next(h for h in row["hands"] if h["actor"]+"."+h["hand"]==who)
    steps = []
    for t in range(1,len(forward)):
        a,b = forward[t-1:t+1]
        p = delta(a,b)[who]
        steps.append(dict(tick=t,**p,bend=giver(b)["bend"],bendStep=abs(giver(a)["bend"]-giver(b)["bend"])))
    section = steps[first:end-1]
    def peak(rows):
        return {m:max(row[m] for row in rows) for m in rows[0] if m!="tick"}
    checks = check(data)
    assert checks["rewindExact"]
    assert forward[:r] == reference[:r] and forward[end-1:] == reference[end-1:]
    for row, expected in zip(forward,reference,strict=True):
        assert prop(row,expected)==dict(mm=0,deg=0) and row["scale"]==expected["scale"]
        for hand, target in zip(row["hands"],expected["hands"],strict=True):
            if hand["actor"]+"."+hand["hand"]!=who:
                assert hand==target
    geometry = skin(label,first,end,original)
    return dict(label=label, actor=data["giver"], release=r, rewindExact=True, propAndOtherHandsExact=True,
                first=steps[r-1], peak=peak(section), wholePeak=peak(steps), steps=section,
                geometry=geometry, intersections=sum(i["intersections"] for i in geometry[1:]),
                newPairs=sum(i["newPairs"] for i in geometry[1:]))


if __name__=="__main__":
    report = {}
    for index in ("0","1"):
        reference = load(index+"-read")["forward"]
        original = {}
        for batch in sorted(folder.glob(index+"-pose-*.bin")):
            key = batch.stem
            record = inspect(key,reference,original)
            report[key] = record
            print(key, "boundary", round(record["first"]["palmMm"],3),
                  "peaks", [round(v,3) for v in record["peak"].values()],
                  "pairs", [g["intersections"] for g in record["geometry"]], "new", record["newPairs"], flush=True)
    if not report:
        raise RuntimeError("Run --relax first")
    write(folder/"pose-report.json",report)
