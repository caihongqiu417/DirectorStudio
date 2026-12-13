"""Causal CPU appearance estimator. Only BGR8 proxy frames and an optional
aligned first image enter the model. No camera, scene or object data needed.
"""
import os
for key in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS'):
    os.environ[key] = '1'
os.environ['OPENCV_IO_MAX_IMAGE_PIXELS'] = str(4096 * 2160)
from pathlib import Path
import json
import cv2
import numpy as np

cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)
FORMAT = 'zaojing/causal-rgb@1'
RESIDUAL = 'zaojing/causal-delta@2'
LOCAL = 'zaojing/causal-delta@3'
SHAPES = ((12, 16), (16,), (16, 3), (3,), (6, 8), (8,), (8, 1), (1,))


def describe(bgr, local=False):
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    # At quarter resolution a 33-pixel neighbourhood can span a room.
    size, outer = (3, 9) if local else (9, 33)
    small = cv2.blur(bgr, (size, size))
    broad = cv2.blur(bgr, (outer, outer))
    fine = cv2.absdiff(gray, cv2.blur(gray, (3, 3)))
    texture = cv2.blur(fine, (size, size))
    x = cv2.merge((bgr, small, broad, fine, texture, cv2.blur(texture, (outer, outer))))
    return x, gray, texture


def proxy(frame):
    h, w = frame.shape[:2]
    return cv2.resize(frame, (max(32, w//4), max(32, h//4)), interpolation=cv2.INTER_AREA)


def carrier(kind):
    # Material colour is already meaningful. White inputs mainly contain
    # shading and silhouettes. Preserve a smaller share of their contrast.
    return 1.0 if kind == 'surface' else .35


class Aligner:
    """DIS backward flow from the current pixel to its source in history."""
    def __init__(self):
        self.dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_ULTRAFAST)
        self.shape = None

    def match(self, cur, prev):
        gray, tex, bgr = cur
        if gray.shape != self.shape:
            self.shape = gray.shape
            y, x = np.indices(gray.shape, dtype=np.float32)
            self.grid = cv2.merge((x, y))
        xy = self.grid + self.dis.calc(gray, prev[0], None)
        old = cv2.remap(prev[2], xy, None, cv2.INTER_LINEAR)
        err = cv2.cvtColor(cv2.absdiff(bgr, old), cv2.COLOR_BGR2GRAY)
        window = cv2.blur(err, (5, 5))
        g = cv2.merge((gray, tex, err, window, cv2.blur(err, (17, 17)),
                       cv2.absdiff(tex, cv2.remap(prev[1], xy, None, cv2.INTER_LINEAR))))
        h, w = gray.shape
        valid = cv2.inRange(xy, (0, 0), (w-1, h-1))
        return xy, g, valid


def sigmoid(z):
    return 1 / (1 + np.exp(-np.clip(z, -40, 40)))


def head(x, w, b, v, c):
    hidden = x @ w
    hidden += b
    np.maximum(hidden, 0, out=hidden)
    out = hidden @ v
    out += c
    return hidden, sigmoid(out)


class Palette:
    """Optional per-shot radial-basis head, fitted to one aligned keyframe.

    Centres are sampled from its proxy only. Correct the frozen network's
    low-frequency colour error. Away from keyframe coverage, activations
    vanish and the frozen predictor remains in control.
    """
    def __init__(self, x, error):
        centres = np.random.default_rng(347).choice(len(x), min(48,len(x)), replace=False)
        self.centres = self.features(x[centres])
        activations = self.basis(x)
        # A small L2 penalty regularises near-duplicate centres.
        gram = activations.T @ activations
        self.weights = np.linalg.solve(gram + np.eye(len(gram), dtype=np.float32),
                                       activations.T @ error)

    def features(self, x):
        # Local colour and 3x3 context, all in 8-bit colour units.
        return np.ascontiguousarray(x[:, :6],dtype=np.float32) / 36

    def basis(self, x):
        a, b = self.features(x), self.centres
        d = a @ b.T
        d -= .5 * (a*a).sum(1,keepdims=True)
        d -= .5 * (b*b).sum(1)
        return np.exp(d, out=d)

    def __call__(self, x):
        return self.basis(x) @ self.weights


def read_model(path):
    raw = json.loads(Path(path).read_text(encoding='utf-8'))
    if raw['format'] not in (FORMAT, RESIDUAL, LOCAL) or raw['pass'] not in ('block', 'surface'):
        raise ValueError('模型格式或输入类型不对')
    params = [np.array(p, np.float32) for p in raw['params']]
    if tuple(p.shape for p in params) != SHAPES or not all(np.isfinite(p).all() for p in params):
        raise ValueError('网络参数有误')
    return raw['pass'], params, raw['format']


class Stream:
    """Create one instance per view. Reset for edits, cuts, rewinds and seeks."""
    def __init__(self, path):
        self.kind, self.params, self.version = read_model(path)
        self.align = Aligner()
        self.reset()

    def reset(self):
        self.last = self.memory = self.shape = self.palette = None

    def step(self, bgr, first=None, *, calibrate=False):
        if bgr.dtype != np.uint8 or bgr.ndim != 3 or bgr.shape[2] != 3 or min(bgr.shape[:2]) < 32:
            raise ValueError('需要至少 32 × 32 的 BGR8 画面')
        if self.shape is not None and bgr.shape != self.shape:
            self.reset()
        full = bgr
        residual = self.version != FORMAT
        scale = carrier(self.kind)
        if residual:
            bgr = proxy(full)
        x, gray, tex = describe(bgr, self.version == LOCAL)
        now = gray, tex, bgr.copy()
        features = x.reshape(-1, 12).astype(np.float32)
        if first is not None:
            if self.last is not None or first.shape != full.shape or first.dtype != np.uint8:
                raise ValueError('彩色参考只可在片段开始时使用，尺寸应与输入相同')
            out = first.copy()
            memory = cv2.addWeighted(proxy(first), 1., bgr, -scale, 0., dtype=cv2.CV_32F) if residual else out
            if calibrate:
                if self.version != LOCAL:
                    raise ValueError('首帧校色需要局部残差模型')
                base = head(features,*self.params[:4])[1]*255
                self.palette = Palette(features, proxy(first).reshape(-1,3)-base)
        else:
            base = head(features, *self.params[:4])[1]
            base *= 255
            if self.palette:
                base += self.palette(features)
                np.clip(base,0,255,out=base)
            if residual:
                base -= scale * bgr.reshape(-1, 3)
            if self.last is not None:
                xy, g, valid = self.align.match(now, self.last)
                prior = cv2.remap(self.memory, xy, None, cv2.INTER_LINEAR)
                gate = head(g.reshape(-1, 6).astype(np.float32), *self.params[4:])[1]
                gate[valid.reshape(-1) == 0] = 0
                base += gate * (prior.reshape(-1, 3) - base)
            if residual:
                memory = base.reshape(bgr.shape)
                correction = cv2.resize(memory, full.shape[1::-1], interpolation=cv2.INTER_LINEAR)
                out = cv2.addWeighted(full, scale, correction, 1., 0., dtype=cv2.CV_8U)
            else:
                memory = out = np.rint(base).astype(np.uint8).reshape(bgr.shape)
        self.last, self.memory, self.shape = now, memory.copy(), full.shape
        return out
