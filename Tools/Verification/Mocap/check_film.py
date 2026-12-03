"""核对收件端作品、逐帧路径追踪日志和完整解码的视频。"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("evidence", type=Path, help="存放 GUI 收件记录和三镜连续排演.mp4 的目录")
    args = parser.parse_args()
    folder = args.evidence
    receipt = json.loads((folder / "作品包异地复开.json").read_text("utf-8-sig"))
    film = folder / "三镜连续排演.mp4"
    source = Path(receipt["openedCopy"])
    with ZipFile(receipt["package"]) as archive:
        document = json.loads(archive.read("project.director"))
        assert json.loads(source.read_text("utf-8-sig")) == document
        for ref, item in receipt["resources"].items():
            assert sha(source.parent / ref) == item["sha256"]
    assert sha(Path(receipt["package"])) == receipt["sha256"]

    log = film.with_suffix(".mp4.log").read_text("utf-8-sig", errors="replace")
    frames = re.findall(r"PT_FRAME frame=(\d+) triangles=(\d+).*?bounces=(\d+) samples=(\d+)", log)
    frame_numbers = [int(row[0]) for row in frames]
    assert frame_numbers == list(range(document["duration"])), frame_numbers
    passes = sorted(set(int(row[3]) for row in frames))
    bounces = sorted(set(int(row[2]) for row in frames))
    assert min(passes) > 0 and min(bounces) > 0
    entries = "stream=codec_name,width,height,avg_frame_rate,nb_read_frames"
    video = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0",
                       "-show_entries", entries, "-of", "json", str(film)]))["streams"][0]
    assert int(video["nb_read_frames"]) == document["duration"]
    numerator, denominator = map(int, video["avg_frame_rate"].split("/"))
    assert numerator == document["fps"] * denominator
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(film), "-f", "null", "-"], check=True)
    groups = [int(row[1]) for row in frames]
    report = {"package": Path(receipt["package"]).name, "packageSha256": receipt["sha256"],
              "reopenedDocumentSha256": sha(source), "assemblySha256": receipt["assemblySha256"],
              "movie": film.name, "movieSha256": sha(film), "bytes": film.stat().st_size,
              "shots": [[s["start"], s["name"]] for s in document["shots"]], "stream": video,
              "pathTracedFrames": len(frames), "samplesPerPixel": passes, "bounces": bounces,
              "trianglesMinMax": [min(groups), max(groups)], "completeFfmpegDecode": True}
    (folder / "成片逐帧复核.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf-8")
    print(json.dumps(report, ensure_ascii=True))


if __name__ == "__main__":
    main()
