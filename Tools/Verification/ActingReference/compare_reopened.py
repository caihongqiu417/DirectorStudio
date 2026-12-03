"""从发送方与接收方另存的工程分别导出完整 4 秒，用解码后的 RGB8 对照两份电影。"""
import argparse
from pathlib import Path
import subprocess
import numpy as np
from verify_study import pixels, read, save, sha


def run(exe, source, output):
    report = read(output / "作品包复开验收.json")
    received = Path(report["receiverSaved"])
    renderings = []
    for doc, name in [(source,"发送端同轮重算"), (received,"导演修订")]:
        video = received.parent / (name + ".mp4")
        subprocess.run([str(exe), "-batchmode", "-force-d3d11", "-logFile", str(video.with_suffix(".log")),
                        "--render", str(doc), str(video), "--width", "640", "--height", "480"], cwd=exe.parent, check=True)
        renderings.append(video)
    sent, reopened = [pixels(video) for video in renderings]
    assert sent.shape == reopened.shape == (96,480,640,3)
    diff = np.abs(sent.astype(np.int16) - reopened)
    over = (diff.max(axis=3)>8).mean(axis=(1,2))
    result = dict(query="独立进程分别调用正式客户端 --render，比较解码 RGB8；每像素三个通道取最大差。",
                  source=str(source), received=str(received), sourcePackageSha256=report["sha256"],
                  player=sha(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),frames=96,width=640,height=480,
                  meanAbsoluteRGB8=float(diff.mean()),peakAbsoluteRGB8=int(diff.max()),
                  fractionOfPixelsOver8=float(over.mean()),maxFractionInAFrame=float(max(over)),frame37FractionOver8=float(over[37]))
    save(output/"收件端成片复核.json",result)
    assert diff.mean()<1 and max(over)<.015,result


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--player",type=Path,required=True)
    parser.add_argument("--project",type=Path,required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    run(args.player.resolve(),args.project.resolve(),args.out.resolve())
