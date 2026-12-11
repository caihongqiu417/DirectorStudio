"""Compare source-image marks and world cells in two saves from the Windows map editor."""
import argparse
import hashlib
import json
from pathlib import Path


def read(path):
    return json.loads(path.read_bytes())["map"]


def sha(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def measure(before, saved, reopened):
    first, last = read(before), read(saved)
    old = {m["cell"]: m["surface"] for m in first.get("referenceMarks") or []}
    new = {m["cell"]: m["surface"] for m in last.get("referenceMarks") or []}
    source = [i for i in sorted(old.keys() | new.keys()) if old.get(i) != new.get(i)]
    a, b = first["referenceCells"], last["referenceCells"]
    assert len(a) == len(b) == 4096
    world = [i for i in range(len(a)) if a[i] != b[i]]
    result = {
        "inputSha256": sha(before), "savedSha256": sha(saved),
        "referenceSize": last["referenceFootprint"]["pixels"], "footprint": last["referenceFootprint"],
        "stageWidthMeters": last["widthMeters"], "worldGrid": last["resolution"],
        "marksBefore": len(old), "marksAfter": len(new), "changedSourceCells": source,
        "changedWorldCells": world, "changedWorldTransitions": sorted({f"{a[i]}->{b[i]}" for i in world}),
        "worldBeforeSha256": hashlib.sha256(bytes(a)).hexdigest(),
        "worldAfterSha256": hashlib.sha256(bytes(b)).hexdigest(),
        "sourceLabelsUnchanged": first["referenceLabels"] == last["referenceLabels"],
        "seedMarksUnchanged": first.get("referenceSeeds") == last.get("referenceSeeds"),
    }
    if reopened:
        again = read(reopened)
        result["reopenedSha256"] = sha(reopened)
        result["marksSurvivedReopen"] = again["referenceMarks"] == last["referenceMarks"]
        result["worldSurvivedReopen"] = again["referenceCells"] == last["referenceCells"]
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("saved", type=Path)
    parser.add_argument("--reopened", type=Path)
    args = parser.parse_args()
    print(json.dumps(measure(args.before, args.saved, args.reopened), indent=2))
