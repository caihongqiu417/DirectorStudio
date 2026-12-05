"""读 1280×800 普通工作台实拍中的「掌心至目标误差」，保留原图路径与 OCR 原文。"""

import argparse
import csv
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unicodedata

from PIL import Image, ImageOps


def read_panels(images, box):
    rows = []
    with tempfile.TemporaryDirectory(prefix="DirectorGripOCR-") as folder:
        temp = Path(folder)
        for i, path in enumerate(images):
            with Image.open(path) as source:
                crop = source.crop(box).convert("L")
                crop = ImageOps.invert(ImageOps.autocontrast(crop))
                crop.resize((crop.width * 3, crop.height * 3), Image.Resampling.LANCZOS).save(
                    temp / f"{i:05}.png"
                )
            frame = re.search(r"(\d+)$", path.stem)
            rows.append(
                dict(
                    image=str(path.resolve()),
                    frame=int(frame[1]) if frame else None,
                    error_cm=None,
                    readout="",
                )
            )
        script = Path(__file__).with_name("panel_ocr.ps1")
        lines = subprocess.check_output(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(script),
                str(temp),
            ],
            encoding="utf-8-sig",
        ).splitlines()
        for raw in lines:
            data = json.loads(raw)
            entry = rows[int(Path(data["file"]).stem)]
            compact = [
                re.sub(r"\s+", "", unicodedata.normalize("NFKC", line)).lower()
                for line in data["lines"]
            ]
            matches = [re.search(r"掌心至目标误差(\d+\.\d)cm", line) for line in compact]
            hits = [m[1] for m in matches if m]
            if len(hits) == 1:
                entry["error_cm"] = float(hits[0])
            entry["readout"] = " | ".join(data["lines"])
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", type=Path, nargs="+")
    parser.add_argument("--glob", default="取样*.png", help="输入目录中的 PNG 匹配模式")
    parser.add_argument(
        "--box",
        type=int,
        nargs=4,
        default=(1013, 665, 1251, 750),
        metavar=("LEFT", "TOP", "RIGHT", "BOTTOM"),
    )
    parser.add_argument("--csv", type=Path)
    args = parser.parse_args()
    images = [
        f
        for item in args.images
        for f in (sorted(item.glob(args.glob)) if item.is_dir() else [item])
    ]
    if not images:
        parser.error("没有找到匹配的原始窗口图像")
    rows = read_panels(images, args.box)
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=rows[0].keys(), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    if args.csv:
        args.csv.write_text(buffer.getvalue(), encoding="utf-8-sig")
    print(buffer.getvalue(), end="")
