"""从作品包取出工程，用正式 Windows 播放器重拍，与打包前的同机位原片比较每一帧。"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile

import cv2
import numpy as np


def render_and_compare(player, package, reference, destination):
    destination.mkdir(parents=True, exist_ok=True)
    movie = destination / "正式包重拍.mp4"
    source = cv2.VideoCapture(str(reference))
    width = int(source.get(cv2.CAP_PROP_FRAME_WIDTH))
    if not source.isOpened():
        raise ValueError(f"无法打开对照片 {reference}")

    with tempfile.TemporaryDirectory(dir=destination) as folder, ZipFile(package) as archive:
        archive.extractall(folder)
        project = Path(folder) / "project.director"
        doc = json.loads(project.read_text("utf-8-sig"))
        subprocess.run([str(player), "-batchmode", "-force-d3d11", "-screen-width", str(width),
                        "-screen-height", str(int(source.get(cv2.CAP_PROP_FRAME_HEIGHT))),
                        "-logFile", str(destination / "正式包重拍.log"), "--render", str(project),
                        str(movie), "--width", str(width)], cwd=player.parent, check=True, timeout=900)

    result = cv2.VideoCapture(str(movie))
    assert result.isOpened() and source.get(cv2.CAP_PROP_FPS) == result.get(cv2.CAP_PROP_FPS) == doc["fps"]
    differences = []
    try:
        while True:
            ok_a, a = source.read()
            ok_b, b = result.read()
            assert ok_a == ok_b, "两段影片长度不同"
            if not ok_a:
                break
            diff = cv2.absdiff(a, b)
            differences.append((float(np.mean(diff)), int(diff.max())))
    finally:
        source.release()
        result.release()
    assert len(differences) == doc["duration"]
    dll = player.parent / "DirectorStudio_Data/Managed/Assembly-CSharp.dll"
    report = dict(fps=doc["fps"], frames=len(differences), width=width,
                  assemblySHA256=hashlib.sha256(dll.read_bytes()).hexdigest(),
                  identicalFrames=sum(peak == 0 for _, peak in differences),
                  worstFrameMeanAbsoluteRGB=max(mean for mean, _ in differences),
                  worstChannelDifference=max(peak for _, peak in differences))
    (destination / "正式包重拍.json").write_text(json.dumps(report, indent=2) + "\n", "utf-8")
    print(report)


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    for name in ("player", "package", "reference", "destination"):
        args.add_argument(name, type=Path)
    p = args.parse_args()
    render_and_compare(*(path.resolve() for path in (p.player, p.package, p.reference, p.destination)))
