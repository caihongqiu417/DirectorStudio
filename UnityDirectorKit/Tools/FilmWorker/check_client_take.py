"""Check a complete take saved by the Windows director UI, including its native MP4."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inspect(take):
    job = json.loads((take / "job.json").read_bytes())
    frames = Path(job["output"])
    project = json.loads(Path(job["project"]).read_bytes())
    report = json.loads((frames / "report.json").read_bytes())
    progress = json.loads((frames / "progress.json").read_bytes())
    count = job["frameCount"]
    assert progress["state"] == report["state"] == "completed"
    assert progress["done"] == len(report["frames"]) == count
    assert report["rayShaders"] and report["hdrpRayTracing"]
    originals = sorted(frames.glob("*.png"))
    assert [p.name for p in originals] == [f"{i:06}.png" for i in range(count)]
    for offset, (png, frame) in enumerate(zip(originals, report["frames"])):
        assert frame["frame"] == job["firstFrame"] + offset
        assert frame["firstIteration"] == 1 and frame["lastIteration"] == job["samples"]
        with Image.open(png) as image:
            assert image.size == (job["width"], job["height"])
            image.verify()

    proof = dict(title=project["title"], sourceSnapshotSha256=digest(Path(job["project"])),
                 resolution=[job["width"], job["height"]], fps=job["fps"], firstFrame=job["firstFrame"],
                 count=count, samplesEveryFrame=job["samples"], unity=report["unity"], gpu=report["device"],
                 api=report["api"], elapsedSeconds=report["elapsedSeconds"], actors=report["projectCast"])
    if count == 1 or project.get("framesOnly", False):
        return proof

    movie = frames / "排演.mp4"
    probe = ["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries",
             "stream=codec_name,r_frame_rate,nb_read_frames,width,height", "-of", "json", str(movie)]
    stream = json.loads(subprocess.check_output(probe))["streams"][0]
    assert stream["codec_name"] == "h264" and int(stream["nb_read_frames"]) == count
    assert stream["r_frame_rate"] == f"{job['fps']}/1"
    assert (stream["width"], stream["height"]) == (job["width"], job["height"])

    # 比较编码后真正解出的第一、中间和最后一帧与对应原帧，误差以 8 位 RGB 色阶记录。
    errors = {}
    for index in sorted({0, count // 2, count - 1}):
        command = ["ffmpeg", "-v", "error", "-i", str(movie), "-vf", f"select=eq(n\\,{index})",
                   "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
        decoded = np.frombuffer(subprocess.check_output(command), dtype=np.uint8)
        with Image.open(originals[index]) as original:
            source = np.asarray(original.convert("RGB"), dtype=np.int16)
        errors[str(index)] = float(np.abs(decoded.reshape(source.shape).astype(np.int16) - source).mean())
    proof.update(nativeMovieSha256=digest(movie), codec=stream["codec_name"], decodedFrames=count,
                 sampledRgbMeanAbsoluteError=errors)
    return proof


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("take", type=Path)
    cli.add_argument("--out", type=Path)
    args = cli.parse_args()
    result = json.dumps(inspect(args.take), ensure_ascii=False, indent=2)
    if args.out:
        args.out.write_text(result + "\n", encoding="utf8")
    print(result)
