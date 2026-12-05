"""用同一个包测两位演员在收势前后的原动捕误差及相邻帧位移，可指定旧版 Git 修订。"""
import argparse
import json
import math
import os
from pathlib import Path
import runpy
import subprocess
from zipfile import ZipFile

root = Path(__file__).resolve().parents[3]
qa = runpy.run_path(str(root / "Tools/Verification/PoseTiming/verify.py"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pack", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--revision")
    args = parser.parse_args()
    output = args.out.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with ZipFile(args.pack) as pack:
        pack.extractall(output)
    film = json.loads((output / "project.director").read_text("utf-8-sig"))
    film["duration"] = 54
    cue = film["combatCues"][0]
    player = qa["private_player"](root / "Build/Windows/DirectorStudio.exe", output,
        Path("D:/ProgramFiles/Unity6.2/Editor/Data"), Path(__file__).with_name("SettleProbe.cs").resolve(),
        revision=args.revision)
    summary = {}
    for name, seconds in ([("legacy", 0)] if args.revision else [("legacy", 0), ("tail", .5)]):
        for role in ("attackTiming", "reactionTiming"):
            cue[role]["settleSeconds"] = seconds
        scene = output / (name + ".director")
        scene.write_text(json.dumps(film, ensure_ascii=False), "utf8")
        dest = output / (name + ".json")
        subprocess.run([player, "-batchmode", "-force-d3d11", "-screen-width", "480", "-screen-height", "270",
                        "-job-worker-count", "2", "-logFile", output / (name + ".log"), scene],
                       cwd=player.parent, env=dict(os.environ, SETTLE_RESULT=str(dest)), timeout=600, check=True)
        report = json.loads(dest.read_text("utf-8-sig"))
        case = dict(result=report["outcome"], frame=report["impact"], reverseMm=report["reverseMm"], actors={})
        for actor in {s["actor"] for s in report["samples"]}:
            poses = [s for s in report["samples"] if s["actor"] == actor]
            def step(channel, f):
                return math.dist([poses[f][channel][k] for k in "xyz"], [poses[f-1][channel][k] for k in "xyz"])
            case["actors"][actor] = dict(armErrorDegAtMark=poses[cue["recover"]]["degreesFromSource"],
                peakWristCm=max(step("hand", f) for f in range(29, 53))*100,
                peakLeftFootCm=max(step("leftFoot", f) for f in range(29, 53))*100,
                peakRightFootCm=max(step("rightFoot", f) for f in range(29, 53))*100)
        summary[name] = case
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    (output / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), "utf8")


if __name__ == "__main__":
    main()
