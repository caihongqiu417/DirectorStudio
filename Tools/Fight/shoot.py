"""用客户端命令行渲染一份工程，并抽成连续帧拼图。用法：python shoot.py 工程.director 输出名 [每几帧取一张] [列数] [起帧] [止帧] [宽]"""
import sys, subprocess, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
exe = ROOT / "Build/Windows/DirectorStudio.exe"
for part in ("Fight", "Gear", "Kit"):
    src = ROOT / "Assets/StreamingAssets" / part; dst = exe.parent / "DirectorStudio_Data/StreamingAssets" / part
    if src.exists(): shutil.copytree(src, dst, dirs_exist_ok=True, ignore=shutil.ignore_patterns("*.meta"))
project = Path(sys.argv[1]).resolve(); name = sys.argv[2]; step = int(sys.argv[3]) if len(sys.argv) > 3 else 4; cols = int(sys.argv[4]) if len(sys.argv) > 4 else 6
a = int(sys.argv[5]) if len(sys.argv) > 5 else 0; e = int(sys.argv[6]) if len(sys.argv) > 6 else 10 ** 6; width = int(sys.argv[7]) if len(sys.argv) > 7 else 480
video = project.parent / (name + ".mp4"); log = project.parent / (name + ".log")
import os, math
if not os.environ.get('SHEET_ONLY'):
    job = subprocess.run([str(exe), "-batchmode", "-force-d3d11", "-logFile", str(log), "--render", str(project), str(video), "--width", "960", "--height", "540"], cwd=exe.parent, timeout=900)
    if job.returncode:
        text = log.read_text("utf-8", errors="replace").splitlines()
        print("渲染失败", job.returncode); print("\n".join([l for l in text if "Exception" in l or "对战" in l or "rror" in l][:30])); sys.exit(1)
sheet = project.parent / (name + ".jpg")
import numpy as np
from PIL import Image, ImageDraw
height = width * 540 // 960
raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(video), "-vf", "scale=%d:%d" % (width, height), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
frames = np.frombuffer(raw, np.uint8).reshape(-1, height, width, 3)
picks = list(range(a, min(e, len(frames) - 1) + 1, step)); rows = max(1, math.ceil(len(picks) / cols))
img = Image.new("RGB", (cols * width, rows * height)); d = ImageDraw.Draw(img)
for k, f in enumerate(picks):
    x, y = (k % cols) * width, (k // cols) * height
    img.paste(Image.fromarray(frames[f]), (x, y)); d.rectangle([x, y, x + 34, y + 14], fill=(0, 0, 0)); d.text((x + 3, y + 1), str(f), fill=(255, 230, 0))
img.save(sheet, quality=86)
print(video, sheet, len(frames), "frames")
