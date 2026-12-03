"""测量发行示例首帧两枚铜饰的高光方向。可使用已有 PNG，或显式指定正式 Player 重新拍摄。"""
import argparse
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image

from build_brooch import PACKAGED


def highlight_axis(rgb, x_center):
    height, width = rgb.shape[:2]
    y, x = np.mgrid[:height, :width]
    x = (x - width * x_center) / height
    y = (y - height * .5) / height
    # 仅取铜芯内圈，以免抛光包边的弧形反光影响测量。
    inside = x*x + y*y < .28**2
    gray = rgb.mean(axis=2)
    weights = np.maximum(gray - np.percentile(gray[inside], 90), 0) * inside
    if weights.sum() <= 0:
        raise ValueError("铜芯区域未测到有效高光。")
    x -= np.average(x, weights=weights)
    y -= np.average(y, weights=weights)
    covariance = np.array([[np.sum(weights*x*x), np.sum(weights*x*y)],
                           [np.sum(weights*x*y), np.sum(weights*y*y)]]) / weights.sum()
    values, axes = np.linalg.eigh(covariance)
    return np.rad2deg(np.arctan2(axes[1, 1], axes[0, 1])) % 180, np.sqrt(values[1]/values[0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("png", type=Path)
    parser.add_argument("--player", type=Path)
    parser.add_argument("--examples", type=Path, default=PACKAGED)
    args = parser.parse_args()
    path = args.png.resolve()
    if args.player:
        path.parent.mkdir(parents=True, exist_ok=True)
        program = args.player.resolve()
        source = (args.examples / "BrushedCopper.director").resolve()
        subprocess.run([str(program), "-batchmode", "-force-d3d11", "-logFile", str(path.with_suffix(".log")),
                        "--trace-still", str(source), str(path), "--width", "900", "--height", "500",
                        "--frame", "0", "--samples", "128", "--bounces", "4"], cwd=program.parent,
                       check=True, timeout=180)
    with Image.open(path) as image:
        if image.size != (900, 500):
            raise ValueError("请使用第 0 帧正式导演相机的 900×500 PNG。")
        pixels=np.asarray(image.convert("RGB"), dtype=float)
    left, ratio_l = highlight_axis(pixels, .25)
    right, ratio_r = highlight_axis(pixels, .75)
    print(f"左铜芯 {left:.2f}°，长短轴比 {ratio_l:.2f}；右铜芯 {right:.2f}°，长短轴比 {ratio_r:.2f}")
    if min(left, 180-left)>10 or abs(right-90)>10 or min(ratio_l,ratio_r)<3:
        raise ValueError("实际拍摄的两条高光未达到横／竖的轴向阈值。")


if __name__ == "__main__":
    main()
