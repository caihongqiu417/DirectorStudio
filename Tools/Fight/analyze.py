"""列出每条 BVH 的出手峰值、髋高和位移，帮助切招式。用法：python analyze.py 文件..."""
import sys, numpy as np, bvhio
def smooth(x, k):
    if k < 2: return x
    w = np.ones(k) / k; return np.convolve(x, w, mode="same")
for path in sys.argv[1:]:
    b = bvhio.read(path); b.data = b.data[2:]; wr, wp = bvhio.forward(b); dt = b.frame_time; n = b.frames
    hips = wp[:, 0]; head = wp[:, bvhio.role(b, "head")]
    stand = np.percentile(head[:, 1] - wp[:, :, 1].min(axis=1), 90)   # 身高近似
    floor = np.percentile(wp[:, :, 1].min(axis=1), 5)
    print("\n== %s  fps %d  %.2fs  身高 %.1f" % (path.replace("\\", "/").split("/")[-1], round(1 / dt), n * dt, stand))
    hh = (hips[:, 1] - floor) / stand
    print("   髋高/身高 起 %.2f 最低 %.2f@%.2fs 终 %.2f   水平位移 %.2f 身高" % (hh[0], hh.min(), hh.argmin() * dt, hh[-1], np.linalg.norm((hips[-1] - hips[0])[[0, 2]]) / stand))
    ev = []
    k = max(1, int(round(.04 / dt)))
    for key in ("rhand", "lhand", "rfoot", "lfoot"):
        j = bvhio.role(b, key)
        rel = wp[:, j] - hips                      # 相对髋，去掉走动
        v = smooth(np.linalg.norm(np.gradient(rel, dt, axis=0), axis=1) / stand, k)
        thr = 2.2 if "hand" in key else 1.8
        i = 1
        while i < n - 1:
            if v[i] > thr and v[i] >= v[i - 1] and v[i] >= v[i + 1]:
                a = i
                while a > 0 and v[a] > thr * .35: a -= 1
                e = i
                while e < n - 1 and v[e] > thr * .35: e += 1
                reach = np.linalg.norm(rel[a:e + 1], axis=1); r = a + int(reach.argmax()); hi = (wp[a:e + 1, j, 1].max() - floor) / stand
                ev.append((i * dt, key, v[i], a * dt, e * dt, r * dt, reach.max() / stand, hi)); i = e + 1
            else: i += 1
    for t, key, sp, a, e, r, reach, h in sorted(ev):
        print("   %5.2fs %-5s 速 %.1f  段 %.2f–%.2f  最远 %.2fs 伸 %.2f 峰高 %.2f" % (t, key, sp, a, e, r, reach, h))

    step=int(round(.5/dt)); sp=np.linalg.norm(np.gradient(hips[:, [0, 2]], dt, axis=0), axis=1)/stand
    print("   髋高:", " ".join("%.2f" % hh[i] for i in range(0, n, step)))
    print("   根速:", " ".join("%.1f" % sp[i] for i in range(0, n, step)))
