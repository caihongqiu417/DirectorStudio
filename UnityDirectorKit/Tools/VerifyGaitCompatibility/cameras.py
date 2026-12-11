"""Compare the Director camera in metres and degrees, including roll about its look direction."""
import argparse
import csv
import json
import math
from pathlib import Path


def load(path):
    poses = {}
    with path.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            key = row["work"], row["pass"], int(row["frame"])
            if key in poses:
                raise ValueError(f"Repeated camera frame {key}")
            poses[key] = tuple(float(row[name]) for name in (
                "x", "y", "z", "upX", "upY", "upZ", "forwardX", "forwardY", "forwardZ", "verticalFov"))
    if not poses:
        raise ValueError(f"No camera samples in {path}")
    return poses


def degrees(a, b):
    x, y, z = a
    i, j, k = b
    cross = (y*k-z*j, z*i-x*k, x*j-y*i)
    return math.degrees(math.atan2(math.hypot(*cross), x*i+y*j+z*k))


def compare(reference, candidate=None):
    first = load(reference)
    if candidate:
        second = load(candidate)
    else:
        second = {(w, "forward", f): v for (w, p, f), v in first.items() if p == "back"}
        first = {k: v for k, v in first.items() if k[1] == "forward"}
    if first.keys() != second.keys():
        raise ValueError("The two players did not record the same camera frames")

    summary = {}
    for key, a in first.items():
        b = second[key]
        group = summary.setdefault(key[0], {"framesCompared": 0, "maximum": {}})
        group["framesCompared"] += 1
        measures = {
            "positionMeters": math.dist(a[:3], b[:3]),
            "upDegrees": degrees(a[3:6], b[3:6]),
            "forwardDegrees": degrees(a[6:9], b[6:9]),
            "verticalFovDegrees": abs(a[9]-b[9]),
        }
        for name, value in measures.items():
            maximum = group["maximum"]
            if name not in maximum or value > maximum[name]["error"]:
                maximum[name] = {"error": value, "frame": key[2], "pass": key[1]}
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path)
    parser.add_argument("--candidate", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    result = compare(args.reference, args.candidate)
    args.out.write_text(json.dumps(result, indent=2), encoding="utf8")
    # Ten micrometres for camera position, one thousandth of a degree for camera rotation and focal angle.
    failed = any(v["error"] > (1e-5 if metric == "positionMeters" else .001)
                 for group in result.values() for metric, v in group["maximum"].items())
    raise SystemExit(failed)
