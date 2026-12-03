"""Compare three little-endian RGB-float frames from the same DirectorStudio camera."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


def display(hdr):
    x = np.maximum(hdr, 0)
    linear = np.clip(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0, 1)
    srgb = np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1 / 2.4) - .055)
    return Image.fromarray(np.rint(srgb * 255).astype(np.uint8))


parser = argparse.ArgumentParser()
for key in ("noisy", "denoised", "reference", "out"):
    parser.add_argument(key, type=Path)
args = parser.parse_args()
w, h = 768, 432
images = [np.fromfile(path, dtype="<f4").reshape(h, w, 3)[::-1] for path in
          (args.noisy, args.denoised, args.reference)]
labels = ["24 spp · 原始采样", "24 spp · OIDN", "384 spp · 参考采样"]
regions = {"whole": (0, 0, w, h), "eyes": (359, 362, 458, 398), "hair": (326, 275, 457, 351)}
report = {"width": w, "height": h, "frame": 64, "bounces": 5, "samples": [24, 24, 384],
          "first_hit_guides": False, "regions": {}}
for name, (x, y, right, bottom) in regions.items():
    local = [a[y:bottom, x:right] for a in images]
    report["regions"][name] = {"bounds_top_left": [x, y, right, bottom],
                               "linear_rgb_mae": [float(np.abs(c - local[2]).mean()) for c in local[:2]]}
views = [display(i) for i in images]
panel = Image.new("RGB", (1240, 552), "#151a1c")
draw = ImageDraw.Draw(panel)
font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 21)
small = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 16)
draw.text((16, 10), "领航员近镜  /  线性 HDR 去噪对照", fill="#e9efee", font=font)
draw.text((16, 43), "同一帧、机位与灯光  ·  768 × 432  ·  5 次反弹  ·  下排为同一处眼睛与发际", fill="#afbfbe", font=small)
for i, v in enumerate(views):
    x = 16 + i * 410
    draw.text((x, 76), labels[i], fill="#e9efee", font=small)
    panel.paste(v.resize((394, 222), Image.Resampling.LANCZOS), (x, 106))
    panel.paste(v.crop((292, 299, 484, 399)).resize((394, 205), Image.Resampling.LANCZOS), (x, 336))
args.out.mkdir(parents=True, exist_ok=True)
panel.save(args.out / "线性HDR去噪对照.png")
(args.out / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report["regions"], indent=2))
