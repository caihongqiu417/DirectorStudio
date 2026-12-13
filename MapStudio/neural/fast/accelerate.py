"""Accelerate only the published local-delta graph. All inputs are BGR8."""
import ctypes as ct
import os
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'stream'))
import temporal as ref
from temporal import cv2, np

SHAPE = (288, 512, 3)


class FastStream(ref.Stream):
    def __init__(self, weights, dll=None):
        super().__init__(weights)
        if self.version != ref.LOCAL:
            raise ValueError('需要局部残差模型')
        if 'AVX2' not in cv2.getCPUFeaturesLine().replace('AVX2?', ''):
            raise RuntimeError('此 DLL 需要 AVX2 和 FMA，请改用原版 Stream')
        path = Path(dll) if dll else Path(os.environ['MAP_DIST']) / 'preview.dll'
        self.lib = ct.CDLL(str(path.resolve(strict=True)))
        ptr = ct.c_void_p
        self.lib.reduce4.argtypes = [ptr, ptr]
        self.lib.compose.argtypes = [ptr, ptr, ct.c_double, ptr]
        self.lib.compose.restype = self.lib.reduce4.restype = None

    def _reduce(self, full):
        small = np.empty((72, 128, 3), np.uint8)
        self.lib.reduce4(full.ctypes.data, small.ctypes.data)
        return small

    def step(self, bgr, first=None, *, calibrate=False):
        if bgr.shape != SHAPE or bgr.dtype != np.uint8 or first is not None:
            return super().step(bgr, first, calibrate=calibrate)
        if self.shape is not None and bgr.shape != self.shape:
            self.reset()
        full = np.ascontiguousarray(bgr)
        small = self._reduce(full)
        x, gray, tex = ref.describe(small, True)
        now = gray, tex, small
        features = x.reshape(-1, 12).astype(np.float32)
        base = ref.head(features, *self.params[:4])[1]
        base *= 255
        if self.palette:
            base += self.palette(features)
            np.clip(base, 0, 255, out=base)
        scale = ref.carrier(self.kind)
        base -= scale * small.reshape(-1, 3)
        if self.last is not None:
            xy, g, valid = self.align.match(now, self.last)
            prior = cv2.remap(self.memory, xy, None, cv2.INTER_LINEAR)
            gate = ref.head(g.reshape(-1, 6).astype(np.float32), *self.params[4:])[1]
            gate[valid.reshape(-1) == 0] = 0
            base += gate * (prior.reshape(-1, 3) - base)
        memory = np.ascontiguousarray(base.reshape(small.shape), np.float32)
        result = np.empty_like(full)
        self.lib.compose(full.ctypes.data, memory.ctypes.data, scale, result.ctypes.data)
        self.last, self.memory, self.shape = now, memory, full.shape
        return result
