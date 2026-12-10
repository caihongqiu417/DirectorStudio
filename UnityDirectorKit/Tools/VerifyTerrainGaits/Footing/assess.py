"""Summarise the actual sole meshes and compare them against the same 0.2.2 reference foot frames."""
import argparse
import csv
import json
import math
from pathlib import Path
from statistics import median, quantiles

KIT = Path(__file__).resolve().parents[3]


def p95_cm(values):
    return round(100 * quantiles(map(abs, values), n=100, method="inclusive")[94], 4)


def analyse(rows, source, group, table):
    gaps = [r["gap"] for r in rows]
    score = [float(r["support_score"]) for r in source]
    weights = [max(r["heelWeight"], r["ballWeight"]) for r in rows]
    ground = [min(gaps[i:i+2]) for i in range(0, len(rows), 2)]
    old_support = [g for g, w in zip(gaps, score) if w >= .65]
    marked_support = [g for g, w in zip(gaps, weights) if w >= .65]
    swing = [r["gap"] for i, r in enumerate(rows)
             if weights[i] <= .2 and score[i] <= .35 and r["clearance"] > .025]
    horizontal = []
    for i, r in enumerate(rows):
        assert r["frame"] == i // 2 and r["side"] == i % 2
        for marker in ("heel", "ball"):
            if i >= 2 and min(r[marker+"Weight"], rows[i-2][marker+"Weight"]) >= .65:
                a, b = r[marker], rows[i-2][marker]
                horizontal.append(math.hypot(a["x"]-b["x"], a["z"]-b["z"]))
        table.append(dict(mode=group, frame=r["frame"], side="LR"[r["side"]], gap_m=r["gap"], sole5pct_m=r["p05"],
                          support_heuristic=round(score[i], 4), heel_weight=r["heelWeight"], ball_weight=r["ballWeight"],
                          swing_clearance_m=r["clearance"], sole_x=r["lowest"]["x"], sole_y=r["lowest"]["y"],
                          sole_z=r["lowest"]["z"], root_yaw_deg=r["yaw"]))
    assert len(old_support) == 84 and len(rows) == 194
    return dict(hasTrack=sum(r["hasPhase"] for r in rows), lowestMinCm=round(100*min(ground), 4),
                lowestMaxCm=round(100*max(ground), 4), firstFrameTurnDegrees=round(abs((rows[2]["yaw"]-rows[0]["yaw"]+180)%360-180),4),
                support84Gap95Cm=p95_cm(old_support), newSupportGap95Cm=p95_cm(marked_support),
                newSupportCount=len(marked_support), swingClearanceCount=len(swing), swingMedianCm=round(100*median(swing),4),
                p95SupportPointHorizontalTravelCmPerFrame=p95_cm(horizontal), supportPointPairCount=len(horizontal),
                extremeFrameSideCm={f"{f}{'LR'[s]}": round(100*rows[2*f+s]["gap"],3) for f in (0,1,76) for s in (0,1)})


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    folder = p.parse_args().folder
    data = json.loads((folder/"result.json").read_text(encoding="utf-8"))
    baseline = KIT / "Examples/Verification/TerrainGait/Soles/sole-contact.csv"
    with baseline.open(encoding="utf-8", newline="") as f:
        source = list(csv.DictReader(f))
    rows = data.pop("rows")
    assert not data["error"] and len(rows) == 3 * len(source) == 582

    table = []
    for mode, group in enumerate(("before", "after", "both")):
        data[group] = analyse(rows[194*mode:194*(mode+1)], source, group, table)
    data["disabledMaxDiffMeters"] = max(abs(row["gap"]-float(old["sole_min_gap_m"]))
                                        for row, old in zip(rows[:194], source))
    with (folder/"measurements.csv").open("w", encoding="utf-8", newline="") as f:
        writer=csv.DictWriter(f, fieldnames=table[0])
        writer.writeheader()
        writer.writerows(table)
    (folder/"summary.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")

    # Thresholds concern this actor, map and capture. First check the independent old build and the signed extremes.
    assert data["disabledMaxDiffMeters"] < .00003
    assert data["both"]["support84Gap95Cm"] < 2 and data["both"]["lowestMinCm"] > -2
    assert data["both"]["firstFrameTurnDegrees"] < 1 < data["before"]["firstFrameTurnDegrees"]
    assert data["knightProfile"] and data["knightAfter"] < .012 < data["knightBefore"]
    assert max(data[k] for k in ("explicitFoot","explicitHand","rigidLength","rewind","absoluteHeight","noSurface","removedCollider")) < .0001
    assert abs(data["floatOffset"] - .4) < .001 and data["changedSupport"] > .02
    assert max(data[k] for k in ("targetPriority","stationaryEndJump","initialHold","flatHold")) < .01
    print(json.dumps(data, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
