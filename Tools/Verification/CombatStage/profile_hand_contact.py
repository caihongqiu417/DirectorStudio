"""在独立 Player 用 06 的《前伸-左臂接触》做真实站位编辑，逐项对照求解结果与耗时。"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import platform
import statistics
import subprocess
import tempfile
import zipfile


here = Path(__file__).resolve().parent
repo = here.parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("project", type=Path, help="前伸-左臂接触.directorpack 或已解包的 project.director")
parser.add_argument("--source", type=Path, default=repo, help="待测源码 checkout，使用其 Unity Library 编译缓存")
parser.add_argument("--player", type=Path, default=repo / "Build/Windows/DirectorStudio.exe")
parser.add_argument("--unity", type=Path, default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
parser.add_argument("--rounds", type=int, default=3)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--compare", type=Path, help="同一作品同样轮数的基线报告")
parser.add_argument("--cached-scrub", action="store_true", help="在优化版内交替保留、释放几何，检查已求解帧的拖动和托管空间")
args = parser.parse_args()
if args.rounds < 1:
    parser.error("轮数至少为一")

spec = importlib.util.spec_from_file_location("pose_timing", here.parent / "PoseTiming/verify.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)
build.ROOT = args.source.resolve()
output = args.output.resolve()
output.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix="DirectorHandCost-") as temp:
    work = Path(temp)
    source = args.project.resolve()
    if source.suffix == ".directorpack":
        unpacked = work / "project"
        with zipfile.ZipFile(source) as package:
            for name in package.namelist():
                if not (unpacked / name).resolve().is_relative_to(unpacked):
                    raise ValueError("作品包内的路径超出解包目录")
            package.extractall(unpacked)
        source = unpacked / "project.director"
    probe = "HandCachedScrubProbe.cs" if args.cached_scrub else "HandContactCostProbe.cs"
    player = build.private_player(args.player.resolve(), work, args.unity.resolve(), here / probe)
    raw = work / "measure.json"
    log = output.with_suffix(".log")
    env = dict(os.environ, HAND_CONTACT_COST=str(raw), HAND_CONTACT_ROUNDS=str(args.rounds))
    subprocess.run([str(player), "-batchmode", "-force-d3d11", "-logFile", str(log), str(source)],
                   cwd=player.parent, env=env, check=True, timeout=900)
    if "HAND_CONTACT_COST_DONE" not in log.read_text(encoding="utf-8", errors="replace"):
        raise RuntimeError("测量未结束，请查看 Player 日志")
    report = json.loads(raw.read_text("utf-8-sig"))
    report.update(commit=subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=build.ROOT, text=True).strip(),
                  projectSha256=hashlib.sha256(source.read_bytes()).hexdigest(), platform=platform.platform(),
                  rounds=8 if args.cached_scrub else args.rounds, mode="cached scrub" if args.cached_scrub else "edit and scrub")

output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
if args.compare:
    baseline = json.loads(args.compare.read_text("utf-8-sig"))
    assert baseline["projectSha256"] == report["projectSha256"] and baseline["rounds"] == report["rounds"]
    columns = ("action", "result", "frame") if args.cached_scrub else ("action", "result", "frame", "point", "normal")
    for old, new in zip(baseline["samples"], report["samples"], strict=True):
        if any(old[k] != new[k] for k in columns):
            raise AssertionError((old, new))
for label in dict.fromkeys(row["action"] for row in report["samples"]):
    times = [r["scrubMs" if args.cached_scrub else "editMs"] for r in report["samples"] if r["action"] == label]
    print(f"{label}  {statistics.median(times):.1f} ms")
