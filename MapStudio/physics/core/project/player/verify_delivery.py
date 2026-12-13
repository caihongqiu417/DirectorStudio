"""Cross-check independently recorded final packages, world joints and surface evidence."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from run import OUT, sha, write
from summary import check


def read(folder,filename):
    return json.loads((folder/filename).read_text("utf-8-sig"))


approved, joints, direct, capture, review = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
results = {"shots":[],"videos":[]}
assert review.parent == capture
for folder in (approved,joints,direct,capture):
    assert read(folder,"run.json")["nullGfx"]
mesh = read(capture,"geometry.json")
metrics = read(approved,"summary.json")
for i,name in enumerate(("0","1","edited")):
    final = read(approved,name+"-read.json")
    track = read(joints,f"{i}.approved.json")
    initial = read(joints,f"{i}.original.json")
    assert track["packageSHA256"] == sha(approved/(name+".directorpack"))
    assert check(final)["rewindExact"]
    assert track["duration"]==initial["duration"]==final["duration"]
    report = dict(index=i, package=track["packageSHA256"], ticks=track["duration"], fps=track["fps"],
                  jointCounts={k:len(v) for k,v in track["bindings"].items()},
                  keys=metrics[name]["vsExport"]["count"], maxError=metrics[name]["vsExport"]["max"])
    results["shots"].append(report)
    for pose,row in zip(track["frames"],final["forward"],strict=True):
        assert pose["tick"]==row["tick"]
        for palm in row["hands"]:
            actor=next(a for a in pose["actors"] if a["id"]==palm["actor"])
            xyz=palm["wrist"]
            assert actor["joints"][palm["hand"]+"Hand"]==[-xyz["x"],xyz["y"],xyz["z"]]
    if i==2:
        r=metrics["edited"]["release"]
        assert track["frames"][:r]==initial["frames"][:r]
        assert metrics["edited"]["surfaceApplied"]==metrics["edited"]["skinCalibrated"]==list(range(r))
        report.update(release=r, intactWearAndJoints=True)
        continue
    shot=read(capture,name+"-soft.json")
    assert shot["forward"]==final["forward"]
    assert sha(capture/(name+"-author.directorpack"))==initial["packageSHA256"]
    immediate=read(direct,name+".direct.json")
    assert sha(capture/(name+"-direct.directorpack"))==immediate["packageSHA256"]
    r=shot["carryEnd"]
    changes={}
    for a,b in zip(immediate["frames"],track["frames"],strict=True):
        for actor,other in zip(a["actors"],b["actors"],strict=True):
            assert actor["id"]==other["id"]
            diff=[joint for joint,p in actor["joints"].items() if other["joints"][joint]!=p]
            if diff:
                assert actor["id"]==shot["giver"] and r<=a["tick"]<r+6
                assert all(key.startswith(shot["giverHand"]) for key in diff)
                changes[a["tick"]]=diff
    report.update(release=r, changedJoints=changes, finalEqualsProbe=True, intersections={})
    for version in ("author","direct","soft"):
        records=mesh[name+"-"+version]
        report["intersections"][version]={row["tick"]:row["allPairs"] for row in records if row["allPairs"]}
    assert all(row["allPairs"]==0 for row in mesh[name+"-soft"][r-1:r+7])

for movie in ("front","back","release-half"):
    video=review/(movie+".mp4")
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-threads","1","-count_frames",
        "-select_streams","v:0","-show_entries","stream=width,height,avg_frame_rate,nb_read_frames",
        "-of","json",video]))["streams"][0]
    assert info["avg_frame_rate"]=="24/1"
    assert int(info["nb_read_frames"])==(52 if movie=="release-half" else 104)
    results["videos"].append(dict(file=str(video),sha256=sha(video),**info))
directory=Path(tempfile.mkdtemp(dir=OUT,prefix="checked-"))
write(directory/"report.json",results)
print(directory)
