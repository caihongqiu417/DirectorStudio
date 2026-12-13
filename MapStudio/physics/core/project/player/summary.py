"""Quantify the live discontinuity and the counterfactual without moving the release frame."""
import json
import math
from pathlib import Path
import sys


def mm(a, b):
    return math.dist([a[k] for k in "xyz"], [b[k] for k in "xyz"]) * 1000


def degrees(a, b):
    # Quaternion distance via chord length avoids acos precision loss near identity.
    def unit(q):
        n = math.hypot(*(q[k] for k in "xyzw"))
        return [q[k]/n for k in "xyzw"]
    u, v = unit(a), unit(b)
    chord = min(math.dist(u, v), math.dist(u, [-x for x in v]))
    return math.degrees(4 * math.asin(min(1, chord / 2)))


def prop(a, b):
    return dict(mm=mm(a["position"], b["position"]), deg=degrees(a["rotation"], b["rotation"]))


def delta(a, b):
    result = dict(prop=prop(a, b))
    for x, y in zip(a["hands"], b["hands"], strict=True):
        assert (x["actor"], x["hand"]) == (y["actor"], y["hand"])
        result[x["actor"] + "." + x["hand"]] = dict(
            palmMm=mm(x["palm"], y["palm"]), wristMm=mm(x["wrist"], y["wrist"]),
            wristDeg=degrees(x["rotation"], y["rotation"]))
        if "relative" in x:
            result[x["actor"] + "." + x["hand"]]["relativeDeg"] = degrees(x["relative"], y["relative"])
    return result


def largest(rows):
    if isinstance(rows[0], dict):
        return {k: largest([row[k] for row in rows]) for k in rows[0]}
    return max(rows)


def read(name):
    return json.loads((folder / (name + ".json")).read_text("utf-8-sig"))


def compare_export(job):
    key = job["label"]
    sample = read(key + "-read")
    expected = read(key + "-expected")
    r = sample["carryEnd"]
    assert [v["tick"] for v in expected] == list(range(r,sample["duration"]))
    errors = []
    for target in expected:
        assert target["id"] == sample["prop"]
        x,y,z = target["position"]
        i,j,k,w = target["rotation"]
        pose = dict(position=dict(x=-x,y=y,z=z), rotation=dict(x=i,y=-j,z=-k,w=w))
        row = sample["forward"][target["tick"]]
        errors.append(dict(**prop(row,pose),
            scale=max(abs(row["scale"][axis]-s) for axis,s in zip("xyz",target["scale"]))))
    return dict(first=r,last=sample["duration"]-1,count=len(expected),max=largest(errors),errors=errors)


def check(data):
    forward = data["forward"]
    reverse = data["backward"][::-1]
    assert len(forward) == len(reverse) == data["duration"]
    for tick, (a, b) in enumerate(zip(forward, reverse)):
        assert a["tick"] == b["tick"] == tick
    return dict(frames=len(forward), rewindExact=forward == reverse,
                rewindMax=largest([delta(a, b) for a, b in zip(forward, reverse)]))


def single(name):
    data = read(name)
    rows = data["forward"]
    stats = dict(**check(data), prop=data["prop"], fps=data["fps"],
                 maxFromStart=largest([prop(rows[0], row) for row in rows]),
                 maxStep=largest([prop(a, b) for a, b in zip(rows, rows[1:])]))
    r = data["carryEnd"]
    if "gripApplied" in rows[0]:
        stats.update(surfaceApplied=[row["tick"] for row in rows if row["gripApplied"]],
                     skinCalibrated=[row["tick"] for row in rows if row["skinCalibrated"]])
    if name == "edited-read" and 0 < r < len(rows):
        reference = read("wear-read")
        assert data["prop"] == reference["prop"] and data["fps"] == reference["fps"]
        stats.update(release=r, keys=data["keys"], last=rows[r-1], first=rows[r], step=delta(rows[r-1], rows[r]),
                     preReleaseMax=largest([delta(row,reference["forward"][i]) for i,row in enumerate(rows[:r])]),
                     stillHeld=[row["tick"] for row in rows[r:] if row["contact"]],
                     tailMaxVsAuthored=largest([prop(row,dict(position=row["authored"],rotation=row["authoredRotation"]))
                                               for row in rows[r:]]))
    return stats


def windows(job):
    results = {}
    impacts = read("landing")
    variants = ["read","cut"] + ["retreat"+str(n) for n in job.get("lengths",[6,8])] + ["retreatAuthor"]
    for variant in variants:
        name = job["label"] + "-" + variant
        data = read(name)
        f = data["forward"]
        r = data["carryEnd"]
        trajectory = [delta(a,b) for a,b in zip(f,f[1:])]
        peaks = {}
        for hand in trajectory[0]:
            peaks[hand] = {}
            for unit in trajectory[0][hand]:
                tick = max(range(1,len(f)), key=lambda t:trajectory[t-1][hand][unit])
                peaks[hand][unit] = dict(tick=tick, value=trajectory[tick-1][hand][unit])
        last = f[r-1 if r>=0 else -1]
        predicted = impacts.get(name)
        results[name] = dict(**check(data), last=last, approach=data["approach"], retreat=data["retreat"],
            giver=data["giver"]+"."+data["giverHand"], receiver=data["receiver"]+"."+data["receiverHand"],
            peaks=peaks, steps=trajectory, release=r if r>=0 else None,
            boundary=trajectory[r-1] if r>=0 else None,
            landing=predicted["landed"]["tick"] if predicted else None,
            remaining=predicted["remaining"] if predicted else None,
            afterLanding=predicted["afterLanding"] if predicted else None)
        print(name,last["tick"],last["owner"],results[name]["landing"])
    return results


def pair(job):
    prefix = job["label"] + "-"
    baseline = job["controls"]
    ref = read(prefix + "ref")
    r = ref["release"]
    variants = ["read", "moved", "miss", "cut"] if baseline else ["read", "uncut"]
    samples = {v: read(prefix+v) for v in variants}
    trial = samples["cut" if baseline else "read"]
    control = samples["miss" if baseline else "uncut"]
    if not baseline:
        # Recompute with the measured last two held poses. The old SDK take
        # carries the original hand timing, not this edited motion.
        r = trial["carryEnd"]
        prediction = read("landing")[trial["label"]]
        modeled = list(ref["rows"][:r])
        for n in prediction["rows"]:
            if n["tick"] >= trial["duration"]:
                break
            x,y,z = n["pose"]["position"]
            i,j,k,w = n["pose"]["rotation"]
            modeled.append(dict(tick=n["tick"], position=dict(x=-x,y=y,z=z),
                                rotation=dict(x=i,y=-j,z=-k,w=w)))
        ref = dict(fps=trial["fps"], rows=modeled, landed=prediction["landed"]["tick"])
    assert trial["fps"] == ref["fps"] and trial["duration"] == len(ref["rows"])
    rows, same = trial["forward"], control["forward"]
    by_frame = []
    for tick, (row, other, sdk) in enumerate(zip(rows, same, ref["rows"], strict=True)):
        by_frame.append(dict(tick=tick, trialVsSDK=prop(row, sdk), controlVsSDK=prop(other, sdk),
            trialVsControl=delta(row, other),
            trialStep=delta(rows[tick-1], row) if tick else None,
            controlStep=delta(same[tick-1], other) if tick else None,
            sdkStep=prop(ref["rows"][tick-1], sdk) if tick else None,
            sampledVsAuthored=prop(row, dict(position=row["authored"], rotation=row["authoredRotation"]))))
        if not baseline and tick == r:
            by_frame[-1]["sdkStep"]=prop(rows[tick-1],sdk)
        if not baseline and tick < r:
            # Do not mix the old take's flight with later retreat experiments.
            for key in ("trialVsSDK","controlVsSDK","sdkStep"):
                by_frame[-1].pop(key)
    details = {}
    for name, data in samples.items():
        f = data["forward"]
        at = data["frame"]
        details[name] = dict(**check(data), exchange=f[at]["owner"], lastOwner=f[r-1]["owner"],
            carryEnd=data["carryEnd"], miss=data["miss"], motionKeys=data["keys"],
            handoffActiveAfterRelease=[row["tick"] for row in f[r:] if row["contact"]])
    return dict(source=trial["label"], control=control["label"], release=r, landed=ref["landed"],
                fps=trial["fps"], samples=details, last=by_frame[r-1], first=by_frame[r],
                tailMaxVsSDK=largest([x["trialVsSDK"] for x in by_frame[r:]]) if not baseline else None,
                tailMaxVsAuthored=largest([x["sampledVsAuthored"] for x in by_frame[r:]]),
                frames=by_frame)


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    summary = {}
    for job in read("input")["jobs"]:
        key = job["label"]
        if job.get("single"):
            summary[key] = single(key + "-read")
            print(key, summary[key]["frames"], "rewind", summary[key]["rewindExact"],
                  "tail", summary[key].get("tailMaxVsAuthored"))
            continue
        if job.get("windows"):
            summary[key] = windows(job)
            continue
        data = pair(job)
        summary[key] = data
        print(key, data["source"], "release", data["release"], "last vs SDK", data["last"].get("trialVsSDK"),
              "first step", data["first"]["trialStep"], "tail error", data["tailMaxVsSDK"])
    for job in read("input")["jobs"]:
        key = job["label"]
        if (folder / (key+"-expected.json")).exists():
            stats = compare_export(job)
            summary[key]["vsExport"]=stats
            print(key, "vs exported", stats["count"],stats["max"])
    target = "review.json" if "--review" in sys.argv[2:] else "summary.json"
    with (folder / target).open("x", encoding="utf8") as output:
        json.dump(summary, output, ensure_ascii=False, allow_nan=False, indent=2)
