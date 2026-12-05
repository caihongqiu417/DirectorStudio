"""从公开的两人试镜包取演员，在 Windows Player 通过与面板相同的命令排练同期动捕。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import zipfile


ROOT = Path(__file__).resolve().parents[3]
CHECK = runpy.run_path(str(ROOT / "Tools/Verification/PoseTiming/verify.py"))


def prepare(source, output, take):
    with zipfile.ZipFile(source) as package:
        doc = json.loads(package.read("project.director").decode("utf-8-sig"))
        for member in package.namelist():
            if member.startswith("Models/"):
                package.extract(member, output)
    doc["title"] = ("谈话排练", "走近握手")[take]
    doc["fps"] = (24, 30)[take]
    doc["duration"] = (425, 86)[take]
    doc["publication"]["description"] = "两位演员在固定全身机位排演 CMU 同时录下的动作。"
    camera = doc["shots"][4]
    camera["name"] = "固定全身"; camera["start"] = 0; camera["keys"][0]["frame"] = 0
    doc["shots"] = [camera]
    for i, actor in enumerate(doc["actors"]):
        actor["position"] = {"x": (1 if i == 0 else -1) * (0.75 if not take else 0.95), "y": 0, "z": 0}
        actor["yaw"] = -82 if i == 0 else 82
        actor["face"] = []
    if take:
        doc["actors"][1]["asset"] = "Knight"
        doc["actors"][1]["name"] = "骑士"
    path = output / "起始.director"
    CHECK["write"](path, doc)
    return path


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--out", type=Path, default=ROOT / "Evidence/PairedMotion")
    cli.add_argument("--actors", type=Path, default=ROOT / "Tools/Guide/练习作品/旅行装Sintel-选角试镜.directorpack")
    args = cli.parse_args()
    with tempfile.TemporaryDirectory(prefix="DirectorPair-") as tmp:
        player = CHECK["private_player"](ROOT / "Build/Windows/DirectorStudio.exe", Path(tmp),
                    Path("D:/ProgramFiles/Unity6.2/Editor/Data"), Path(__file__).with_name("PairedMotionProbe.cs"))
        lib = Path("Examples/Motions")
        shutil.copytree(ROOT / "Assets/StreamingAssets" / lib, player.parent / "DirectorStudio_Data/StreamingAssets" / lib, dirs_exist_ok=True)
        for i in (0, 1):
            out = args.out.resolve() / ("交谈", "握手")[i]
            out.mkdir(parents=True, exist_ok=True)
            project = prepare(args.actors, out, i)
            log = out / "验证.log"
            CHECK["command"](player, [project], log, dict(os.environ, PAIRED_OUTPUT=str(out), PAIRED_TAKE=str(i)))
            print(next(line for line in log.read_text("utf-8-sig").splitlines() if line.startswith("PAIRED_MEASURE")))
