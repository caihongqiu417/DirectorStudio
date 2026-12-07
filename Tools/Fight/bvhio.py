"""BVH 读写与正向运动学。坐标保持 BVH 原样（右手系，Y 向上）。"""
import numpy as np


class Bvh:
    def __init__(self):
        self.names = []; self.parents = []; self.offsets = []; self.ends = []
        self.channels = []          # 每个关节的通道名列表
        self.frame_time = 1 / 60
        self.data = None            # (帧, 总通道)

    @property
    def frames(self): return self.data.shape[0]

    def index(self, name): return self.names.index(name)

    def find(self, *aliases):
        low = [n.lower() for n in self.names]
        for a in aliases:
            if a.lower() in low: return low.index(a.lower())
        return -1

    def slices(self):
        out = []; at = 0
        for ch in self.channels:
            out.append((at, at + len(ch))); at += len(ch)
        return out

    def copy(self):
        b = Bvh(); b.names = list(self.names); b.parents = list(self.parents)
        b.offsets = [o.copy() for o in self.offsets]; b.ends = [None if e is None else e.copy() for e in self.ends]
        b.channels = [list(c) for c in self.channels]; b.frame_time = self.frame_time; b.data = self.data.copy()
        return b


def read(path):
    tokens = open(path, encoding="utf-8", errors="replace").read().split()
    b = Bvh(); at = 0; stack = []
    assert tokens[at].upper() == "HIERARCHY"; at += 1
    while tokens[at].upper() != "MOTION":
        t = tokens[at].upper()
        if t in ("ROOT", "JOINT"):
            at += 1; name = tokens[at]; at += 1
            while tokens[at] != "{": name += " " + tokens[at]; at += 1
            b.names.append(name); b.parents.append(stack[-1] if stack else -1)
            b.offsets.append(np.zeros(3)); b.ends.append(None); b.channels.append([])
            stack.append(len(b.names) - 1); at += 1
        elif t == "OFFSET":
            b.offsets[stack[-1]] = np.array([float(x) for x in tokens[at + 1:at + 4]]); at += 4
        elif t == "CHANNELS":
            n = int(tokens[at + 1]); b.channels[stack[-1]] = tokens[at + 2:at + 2 + n]; at += 2 + n
        elif t == "END":
            at += 3  # End Site {
            assert tokens[at].upper() == "OFFSET"
            b.ends[stack[-1]] = np.array([float(x) for x in tokens[at + 1:at + 4]]); at += 4
            assert tokens[at] == "}"; at += 1
        elif t == "}":
            stack.pop(); at += 1
        else:
            raise ValueError("意外的标记 " + tokens[at])
    at += 1
    assert tokens[at].rstrip(":").upper() == "FRAMES"; frames = int(tokens[at + 1]); at += 2
    while tokens[at].rstrip(":").upper() != "TIME": at += 1
    b.frame_time = float(tokens[at + 1]); at += 2
    width = sum(len(c) for c in b.channels)
    b.data = np.array(tokens[at:at + frames * width], dtype=np.float64).reshape(frames, width)
    return b


def axis_matrix(axis, degrees):
    r = np.radians(degrees); c, s = np.cos(r), np.sin(r); n = len(r)
    m = np.zeros((n, 3, 3)); i = "XYZ".index(axis); j, k = (i + 1) % 3, (i + 2) % 3
    m[:, i, i] = 1; m[:, j, j] = c; m[:, j, k] = -s; m[:, k, j] = s; m[:, k, k] = c
    return m


def local_transforms(b):
    """返回每个关节的局部旋转矩阵 (帧,关节,3,3) 和位移通道 (帧,关节,3)。"""
    f = b.frames; n = len(b.names)
    rot = np.tile(np.eye(3), (f, n, 1, 1)); pos = np.zeros((f, n, 3))
    for j, (a, e) in enumerate(b.slices()):
        m = np.tile(np.eye(3), (f, 1, 1))
        for c, name in enumerate(b.channels[j]):
            v = b.data[:, a + c]; kind = name[1:].lower(); ax = name[0].upper()
            if kind == "position": pos[:, j, "XYZ".index(ax)] = v
            else: m = m @ axis_matrix(ax, v)
        rot[:, j] = m
    return rot, pos


def forward(b):
    """世界旋转 (帧,关节,3,3) 与世界位置 (帧,关节,3)。"""
    rot, pos = local_transforms(b); f = b.frames; n = len(b.names)
    wr = np.zeros_like(rot); wp = np.zeros((f, n, 3))
    for j in range(n):
        p = b.parents[j]; off = b.offsets[j] + pos[:, j]
        if p < 0: wr[:, j] = rot[:, j]; wp[:, j] = off
        else:
            wr[:, j] = wr[:, p] @ rot[:, j]
            wp[:, j] = wp[:, p] + np.einsum("fij,fj->fi", wr[:, p], off)
    return wr, wp


def end_positions(b, wr, wp):
    out = {}
    for j, e in enumerate(b.ends):
        if e is not None: out[j] = wp[:, j] + np.einsum("fij,j->fi", wr[:, j], e)
    return out


def euler_from_matrix(m, order):
    """按通道顺序 order（如 'ZYX'，表示 R=Rz·Ry·Rx）分解，返回度数 (帧,3)，与通道同序。"""
    i, j, k = ("XYZ".index(c) for c in order)
    sign = 1.0 if (j - i) % 3 == 1 else -1.0
    out = np.zeros((m.shape[0], 3))
    s = np.clip(sign * m[:, i, k], -1, 1)
    out[:, 1] = np.arcsin(s)
    out[:, 0] = np.arctan2(-sign * m[:, j, k], m[:, k, k])
    out[:, 2] = np.arctan2(-sign * m[:, i, j], m[:, i, i])
    return np.degrees(out)


def write(b, path):
    lines = ["HIERARCHY"]
    children = {i: [] for i in range(len(b.names))}
    for i, p in enumerate(b.parents):
        if p >= 0: children[p].append(i)

    def emit(i, depth):
        pad = "\t" * depth
        lines.append(pad + ("ROOT " if b.parents[i] < 0 else "JOINT ") + b.names[i]); lines.append(pad + "{")
        lines.append(pad + "\tOFFSET %.5f %.5f %.5f" % tuple(b.offsets[i]))
        lines.append(pad + "\tCHANNELS %d %s" % (len(b.channels[i]), " ".join(b.channels[i])))
        for c in children[i]: emit(c, depth + 1)
        if b.ends[i] is not None:
            lines.extend([pad + "\tEnd Site", pad + "\t{", pad + "\t\tOFFSET %.5f %.5f %.5f" % tuple(b.ends[i]), pad + "\t}"])
        lines.append(pad + "}")
    emit(0, 0)
    lines.extend(["MOTION", "Frames: %d" % b.frames, "Frame Time: %.7f" % b.frame_time])
    for row in b.data: lines.append(" ".join("%.4f" % v for v in row))
    open(path, "w", encoding="ascii", newline="\n").write("\n".join(lines) + "\n")


ROLES = {
    "hips": ("Hips",), "chest": ("Spine1", "Chest", "Spine2", "Thorax"), "head": ("Head", "HEad"),
    "lhand": ("LeftHand",), "rhand": ("RightHand",), "lfoot": ("LeftFoot",), "rfoot": ("RightFoot",),
    "lthigh": ("LeftUpLeg",), "rthigh": ("RightUpLeg",), "ltoe": ("LeftToeBase", "LeftToes"), "rtoe": ("RightToeBase", "RightToes"),
    "lelbow": ("LeftForeArm",), "relbow": ("RightForeArm",), "lknee": ("LeftLeg",), "rknee": ("RightLeg",),
    "lshoulder": ("LeftArm",), "rshoulder": ("RightArm",), "neck": ("Neck1", "Neck"),
}


def role(b, key): return b.find(*ROLES[key])
