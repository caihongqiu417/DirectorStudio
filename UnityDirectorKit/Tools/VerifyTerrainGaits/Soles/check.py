"""Check the published 97-frame shoe measurements, optionally comparing a new Player capture."""
import argparse
import csv
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
EVIDENCE = HERE.parents[2] / "Examples/Verification/TerrainGait"


def percent95_absolute(values):
    ordered = sorted(map(abs, values))
    index = .95 * (len(ordered) - 1)
    lo, hi = math.floor(index), math.ceil(index)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (index - lo)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--observed", type=Path, help="samples.json from the optional Win64 probe")
    args = parser.parse_args()
    with (EVIDENCE / "frames.csv").open(encoding="utf-8-sig", newline="") as file:
        baseline = list(csv.DictReader(file))
    with (EVIDENCE / "Soles/sole-contact.csv").open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == 194 and len(baseline) == 97
    lowest = []
    for frame in range(97):
        pair = rows[2 * frame:2 * frame + 2]
        for r, side, original in zip(pair, ("L", "R"), ("leftSoleGap", "rightSoleGap")):
            assert int(r["frame"]) == frame and r["side"] == side
            assert abs(float(r["time_s"]) - frame / 24) < .000001
            for kind, gap in (("anchor", "anchor_gap_m"), ("sole", "sole_min_gap_m")):
                delta = float(r[kind + "_y_m"]) - float(r[kind + "_ground_y_m"])
                assert abs(delta - float(r[gap])) < .000001, (frame, side, gap)
            assert abs(float(r["anchor_gap_m"]) - float(baseline[frame][original])) < .000001
            assert float(r["measured_ground_delta_m"]) < .000001
        lowest.append(min(float(r["sole_min_gap_m"]) for r in pair))

    supports = [r for r in rows if float(r["support_score"]) >= .65]
    assert len(supports) == 84
    if args.observed:
        observed = json.loads(args.observed.read_text(encoding="utf-8-sig"))
        assert not observed.get("error") and len(observed["rows"]) == len(rows)
        for r, actual in zip(rows, observed["rows"]):
            assert (int(r["frame"]), r["side"]) == (actual["frame"], "LR"[actual["side"]])
            for col, key in (("anchor_gap_m", "anchorGap"), ("sole_min_gap_m", "shoeGap"),
                             ("sole_p05_gap_m", "p05"), ("anchor_ik_gap_m", "anchorIK"),
                             ("sole_ik_gap_m", "shapeIK")):
                assert abs(float(r[col]) - actual[key]) < .00003, (actual["frame"], r["side"], col)
    print(f"{len(rows)} shoe frames. Lower of two shoes: {100 * min(lowest):+.2f} to {100 * max(lowest):+.2f} cm.")
    for key in ("sole_min_gap_m", "anchor_ik_gap_m", "sole_ik_gap_m"):
        p95 = percent95_absolute(float(r[key]) for r in supports)
        print(f"{key}: {p95 * 100:.2f} cm (95th percentile of absolute gap, {len(supports)} probable support frames).")


if __name__ == "__main__":
    main()
