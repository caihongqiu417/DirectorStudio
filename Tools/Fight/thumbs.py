"""给每条招式画一张接触瞬间的剪影缩略图，供界面的招式卡使用。用法：python thumbs.py <Fight 目录>"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw
import bvhio
root = sys.argv[1]; out = os.path.join(root, "Thumbs"); os.makedirs(out, exist_ok=True)
catalog = json.load(open(os.path.join(root, "moves.json"), encoding="utf-8"))
S = 192
for m in catalog["moves"]:
    b = bvhio.read(os.path.join(root, "Moves", m["id"] + ".bvh")); wr, wp = bvhio.forward(b)
    t = m.get("contact", m["duration"] * .5); f = min(b.frames - 1, int(round(t / b.frame_time)))
    l, r = bvhio.role(b, "lthigh"), bvhio.role(b, "rthigh")
    across = wp[f, r] - wp[f, l]; front = -np.cross(across, [0, 1, 0]); front[1] = 0; front /= max(1e-9, np.linalg.norm(front))
    # 四分之三侧面：朝向稍微转向画面右方
    a = np.radians(-62); axis = np.array([front[0] * np.cos(a) - front[2] * np.sin(a), 0, front[0] * np.sin(a) + front[2] * np.cos(a)])
    p = wp[f] - wp[f, 0] * [1, 0, 1]; x = p @ axis; y = p[:, 1]
    lo, hi = min(0, y.min()), y.max(); k = (S * .8) / max(hi - lo, x.max() - x.min(), 1e-6)
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    pts = [(S / 2 + (x[j] - (x.max() + x.min()) / 2) * k, S * .92 - (y[j] - lo) * k) for j in range(len(b.names))]
    w = max(6, int(k * (hi - lo) * .055))
    limb = bvhio.role(b, m["limb"]) if m.get("limb") else -1
    for j, par in enumerate(b.parents):
        if par >= 0: d.line([pts[par], pts[j]], fill=(255, 255, 255, 255), width=w)
    for j in range(len(b.names)): d.ellipse([pts[j][0] - w / 2, pts[j][1] - w / 2, pts[j][0] + w / 2, pts[j][1] + w / 2], fill=(255, 255, 255, 255))
    h = bvhio.role(b, "head"); hr = w * 1.25
    if h >= 0:
        e = bvhio.end_positions(b, wr, wp).get(h); top = pts[h] if e is None else (S / 2 + ((e[f] - wp[f, 0] * [1, 0, 1]) @ axis - (x.max() + x.min()) / 2) * k, S * .92 - (e[f][1] - lo) * k)
        cx, cy = (pts[h][0] + top[0]) / 2, (pts[h][1] + top[1]) / 2
        d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=(255, 255, 255, 255))
    if limb >= 0: d.ellipse([pts[limb][0] - w, pts[limb][1] - w, pts[limb][0] + w, pts[limb][1] + w], fill=(255, 196, 92, 255))
    img.resize((96, 96), Image.LANCZOS).save(os.path.join(out, m["id"] + ".png"))
print(len(catalog["moves"]), "thumbs")
