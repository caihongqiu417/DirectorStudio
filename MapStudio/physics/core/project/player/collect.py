"""Collect compatible Unity readbacks. All copies stay in a new evidence directory."""
import json
from pathlib import Path
import shutil
import tempfile
import sys
from run import OUT, write, sha


def read(path):
    return json.loads(path.read_text("utf-8-sig"))


def base(project):
    checks = read(project / "checksums.json")
    sources = read(project / "sources.json")
    sources = {k:v for k,v in sources.items() if k.startswith("Assets/")}
    runtime = read(project / "run.json")
    assert runtime["nullGfx"] and runtime["hashesUnchanged"]
    rows = {}
    for name in ("0-read", "1-read", "0-retreatAuthor", "1-retreatAuthor", "wear-read"):
        data = read(project / (name + ".json"))
        assert data["forward"] == data["backward"][::-1]
        rows[name] = [{k:frame[k] for k in ("tick","position","rotation","scale","hands","owner")}
                      for frame in data["forward"]]
    return checks, sources, runtime["player"], rows


def main():
    folders = [(OUT / name).resolve(strict=True) for name in sys.argv[1:]]
    if not folders or any(f.parent != OUT or not f.name.startswith("windows-") for f in folders):
        raise ValueError("Supply the names of private windows-* runs")
    reference = base(folders[0])
    out = Path(tempfile.mkdtemp(dir=OUT, prefix="samples-"))
    report = {}
    for group in folders:
        assert base(group) == reference, "Changed source, Player, package or sampled pose"
        for name in ("wear-read", "0-read", "1-read", "0-cut", "1-cut"):
            file = group / (name+".json")
            if name not in report:
                shutil.copyfile(file, out / file.name)
                report[name] = dict(input=str(file), sha256=sha(file))
        metrics = read(group / "summary.json")
        for index in ("0", "1"):
            for name, row in metrics[index].items():
                if "-retreat" not in name or name in report:
                    continue
                assert row["rewindExact"]
                file = group / (name+".json")
                data = read(file)
                r = data["carryEnd"]
                assert data["forward"] == data["backward"][::-1]
                assert r == data["frame"] + data["retreat"] + 1 and data["miss"]
                assert data["forward"][r-1]["owner"] == data["giver"] and not data["forward"][r]["contact"]
                shutil.copyfile(file, out / file.name)
                report[name] = dict(input=str(file), sha256=sha(file), start=r, predictedContact=row["landing"],
                                    afterContact=row["afterLanding"], peak=row["peaks"][row["receiver"]])
    write(out / "provenance.json", report)
    print(out)


if __name__ == "__main__":
    main()
