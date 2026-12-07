"""把一条或一对 BVH 画成火柴人连续帧，并标出四肢末端速度，用来挑招式的起止与接触帧。
用法：python sheet.py 输出.png 甲.bvh [乙.bvh] [--step 帧距] [--from 秒] [--to 秒] [--cols 列数]"""
import sys
import numpy as np
from PIL import Image, ImageDraw
import bvhio

COLORS = [(40, 60, 200), (200, 60, 40)]


def facing(b, wp):
    l, r = bvhio.role(b, "lthigh"), bvhio.role(b, "rthigh")
    across = wp[:, r] - wp[:, l]; front = np.cross(across, [0, 1, 0])  # BVH 右手系：右×上=后，取反为前
    front = -front; front[:, 1] = 0
    n = np.linalg.norm(front, axis=1, keepdims=True); return front / np.maximum(n, 1e-9)


def load(path, t0, t1):
    b = bvhio.read(path); wr, wp = bvhio.forward(b)
    a = int(round(t0 / b.frame_time)); e = b.frames if t1 is None else min(b.frames, int(round(t1 / b.frame_time)) + 1)
    return b, wp[a:e], a


def main():
    args = sys.argv[1:]; out = args[0]; files = []; step = None; t0 = 0; t1 = None; cols = 12; i = 1
    while i < len(args):
        if args[i] == "--step": step = int(args[i + 1]); i += 2
        elif args[i] == "--from": t0 = float(args[i + 1]); i += 2
        elif args[i] == "--to": t1 = float(args[i + 1]); i += 2
        elif args[i] == "--cols": cols = int(args[i + 1]); i += 2
        else: files.append(args[i]); i += 1
    clips = [load(f, t0, t1) for f in files]
    b0, wp0, first = clips[0]; n = min(c[1].shape[0] for c in clips)
    if step is None: step = max(1, n // (cols * 3))
    picks = list(range(0, n, step)); rows = (len(picks) + cols - 1) // cols
    allp = np.concatenate([c[1][:n].reshape(-1, 3) for c in clips])
    height = allp[:, 1].max() - min(0, allp[:, 1].min()); floor = allp[:, 1].min()
    # 以首帧两人连线（单人时以首帧朝向）为画面横轴，纵深为第二视图
    if len(clips) > 1:
        axis = clips[1][1][0, 0] - wp0[0, 0]; axis[1] = 0
    else:
        axis = facing(b0, wp0)[0]
    axis = axis / max(1e-9, np.linalg.norm(axis)); depth = np.cross([0, 1, 0], axis)
    centre = np.mean([c[1][:n, 0] for c in clips], axis=0)  # 每帧所有人的髋中点
    cell = 190; scale = cell * .78 / max(height, 1e-6); view_h = cell
    img = Image.new("RGB", (cols * cell, rows * (view_h * 2 + 18) + 150), (255, 255, 255)); d = ImageDraw.Draw(img)
    for k, f in enumerate(picks):
        cx = (k % cols) * cell + cell // 2; top = (k // cols) * (view_h * 2 + 18)
        d.text((cx - cell // 2 + 3, top + 2), "%d  %.2fs" % (first + f, (first + f) * b0.frame_time), fill=(0, 0, 0))
        for view in range(2):
            base = top + 14 + view_h * (view + 1) - 8
            d.line([(cx - cell // 2, base), (cx + cell // 2, base)], fill=(210, 210, 210))
            for ci, (b, wp, _) in enumerate(clips):
                p = wp[f] - centre[f] * [1, 0, 1]
                x = p @ (axis if view == 0 else depth); y = p[:, 1] - floor
                pts = [(cx + x[j] * scale, base - y[j] * scale) for j in range(len(b.names))]
                for j, par in enumerate(b.parents):
                    if par >= 0: d.line([pts[par], pts[j]], fill=COLORS[ci % 2], width=2)
                for key, col in (("rhand", (0, 160, 0)), ("lhand", (0, 160, 160)), ("rfoot", (220, 140, 0)), ("lfoot", (160, 0, 160))):
                    j = bvhio.role(b, key)
                    if j >= 0: d.ellipse([pts[j][0] - 3, pts[j][1] - 3, pts[j][0] + 3, pts[j][1] + 3], fill=col)
                h = bvhio.role(b, "head")
                if h >= 0: d.ellipse([pts[h][0] - 5, pts[h][1] - 9, pts[h][0] + 5, pts[h][1] + 1], outline=COLORS[ci % 2])
    # 速度曲线：四肢末端，单位为身高每秒
    top = rows * (view_h * 2 + 18) + 8; w = cols * cell - 40
    d.rectangle([20, top, 20 + w, top + 130], outline=(160, 160, 160))
    for ci, (b, wp, _) in enumerate(clips):
        for key, col in (("rhand", (0, 160, 0)), ("lhand", (0, 160, 160)), ("rfoot", (220, 140, 0)), ("lfoot", (160, 0, 160))):
            j = bvhio.role(b, key)
            if j < 0: continue
            v = np.linalg.norm(np.diff(wp[:n, j], axis=0), axis=1) / b.frame_time / max(height, 1e-6)
            pts = [(20 + w * t / max(1, n - 1), top + 130 - min(130, v[t] * 13 + ci * 0)) for t in range(len(v))]
            d.line(pts, fill=col if ci == 0 else tuple(int(c * .55) for c in col), width=1)
    for f in picks: d.line([(20 + w * f / max(1, n - 1), top + 126), (20 + w * f / max(1, n - 1), top + 130)], fill=(0, 0, 0))
    for s in range(0, int(n * b0.frame_time * 4) + 1):
        x = 20 + w * (s / 4 / b0.frame_time) / max(1, n - 1)
        if x <= 20 + w: d.text((x, top + 132), "%.2f" % (first * b0.frame_time + s / 4), fill=(90, 90, 90))
    img.save(out); print(out, "frames", n, "step", step, "fps", round(1 / b0.frame_time))


if __name__ == "__main__": main()
