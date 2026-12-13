"""Read four mesh areas and all object triangles from the Unity-only probe."""
import struct
from relax import load, parts, number, contact, folder, write, check, delta


def inspect(name):
    clip = load(name)
    assert check(clip)["rewindExact"]
    rows = []
    with (folder/(name+".bin")).open("rb") as f:
        for i,frame in enumerate(clip["forward"]):
            assert number(f)==i
            pads=struct.unpack("<2f",f.read(8))
            hands = [parts(f) for _ in range(4)]
            obj = parts(f)
            stats = []
            body = frame["hands"]
            for j,(surface,skeleton) in enumerate(zip(hands,body)):
                # Full intersection test. Measure distances to 20 mm for the
                # giver's active hand in addition to reading both calibrated pads.
                giving = skeleton["actor"]==clip["giver"] and skeleton["hand"]==clip["giverHand"]
                pairs, info = contact(surface,obj,giving)
                stats.append(dict(actor=skeleton["actor"],side=skeleton["hand"],**info))
            total=sum(h["intersections"] for h in stats)
            rows.append(dict(tick=i,owner=frame["owner"],giverPadMm=pads[0],receiverPadMm=pads[1],
                             allPairs=total,hands=stats,
                             steps=delta(clip["forward"][i-1],frame) if i else None))
        assert f.read(1)==b""
    return rows


report = {}
for index in ("0","1"):
    direct,soft = [load(index+"-"+mode) for mode in ("direct","soft")]
    for a,b in zip(direct["forward"],soft["forward"],strict=True):
        assert a["position"]==b["position"] and a["rotation"]==b["rotation"] and a["scale"]==b["scale"]
        if not direct["carryEnd"] <= a["tick"] < direct["carryEnd"] + 6:
            assert a==b
        for hand,other in zip(a["hands"],b["hands"],strict=True):
            if (hand["actor"],hand["hand"]) != (direct["giver"],direct["giverHand"]):
                assert hand==other
    for mode in ("author","direct","soft"):
        key = index+"-"+mode
        data = inspect(key)
        r = direct["carryEnd"]
        print(key, [s["allPairs"] for s in data[r-1:r+7]],flush=True)
        report[key] = data
write(folder/"geometry.json",report)
