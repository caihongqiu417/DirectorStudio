"""Optional first-pair calibration. Frozen v4 colour features, shot-local fit.

A keyframe is a simultaneous pair of 512x288 material and finished frames.
Only the fitted map persists. No old pixel colours, coordinates or scene
identifiers participate in prediction. Other inputs retain the v4 path.
"""
import ctypes as ct
from accelerate import FastStream, SHAPE, np


def colour_basis(params):
    # Probe the trained 12->16 affine layer on a locally uniform colour.
    # All three BGR neighbourhoods then equal the centre and texture is zero.
    # Unit normals put every rectifier in the same 8-bit units as the RGB skip.
    w = params[0][:9].reshape(3, 3, 16).sum(0, dtype=np.float64)
    norm = np.linalg.norm(w, axis=0)
    basis = np.vstack((params[1], w))
    return np.divide(basis, norm, out=np.zeros_like(basis), where=norm != 0)


def design(bgr, basis):
    x = bgr.reshape(-1, 3).astype(np.float64)
    h = np.maximum(x @ basis[1:] + basis[0], 0)
    return np.column_stack((x, h))


def moment(bgr, target, basis):
    # Augmented second moments let every candidate reuse the same pixel sums.
    x = design(bgr, basis)
    y = target.reshape(-1, 3).astype(np.float64) - x[:, :3]
    data = np.column_stack((np.ones(len(x)), x, y))
    return data.T @ data / len(x)


def readouts(m):
    mu = m[0, 1:]
    cov = m[1:, 1:] - np.outer(mu, mu)
    eig, vec = np.linalg.eigh(cov[:-3, :-3])
    eig = np.maximum(eig, 0)
    # Sweep one power of two per float32 fraction bit. The data choose the
    # penalty. Also compare a constant shift and leaving the input unchanged.
    if eig[-1] > 0:
        ratios = np.exp2(np.arange(-np.finfo(np.float32).nmant, 1))
        reg = eig[-1] * ratios
        w = vec @ ((vec.T @ cov[:-3, -3:]) / (eig + reg[:, None])[:, :, None])
    else:
        w = np.zeros((np.finfo(np.float32).nmant + 1, len(eig), 3))
    w = np.concatenate([np.zeros((1, len(eig), 3)), w[::-1]])
    bias = mu[-3:] - mu[:-3] @ w
    maps = np.concatenate((bias[:, None, :], w), axis=1)
    return np.concatenate((np.zeros_like(maps[:1]), maps))


def fit(key, first, basis, native=None):
    # Validation holds out whole regions (left/right/top/bottom), not random
    # adjacent pixels. There is no next-frame supervision or per-shot knob.
    if native is None:
        h, w = key.shape[:2]
        parts = np.array([moment(key[y:y+h//2, x:x+w//2], first[y:y+h//2, x:x+w//2], basis)
                          for y in (0, h//2) for x in (0, w//2)])
    else:
        if key.shape!=SHAPE or first.shape!=SHAPE or basis.shape!=(4,16):
            raise ValueError('首帧或特征维度有误')
        a,b = (np.ascontiguousarray(t,np.uint8) for t in (key,first))
        planes = np.ascontiguousarray(basis,np.float64)
        parts = np.zeros((4,23,23))
        native(a.ctypes.data,b.ctypes.data,planes.ctypes.data,parts.ctypes.data)
    errors = []
    for pair in ([0, 1], [2, 3], [0, 2], [1, 3]):
        train = parts[pair].mean(0)
        valid = parts.sum(0)/2 - train
        maps = readouts(train)
        residual = np.concatenate((maps, np.broadcast_to(-np.eye(3), (len(maps), 3, 3))), axis=1)
        errors.append(((valid @ residual) * residual).sum((1, 2)))
    cv = np.mean(errors, axis=0)
    winner = int(cv.argmin())
    transform = readouts(parts.mean(0))[winner].copy()
    transform[1:4] += np.eye(3)
    report = dict(choice=winner, relativePenalty=2.**(2-winner) if winner>=2 else None,
                  heldOutMSE=(cv / 3).tolist())
    return np.ascontiguousarray(transform, np.float32), report


class ShotStream(FastStream):
    """Pass first=aligned_bgr, calibrate=True once after reset to opt in."""
    def __init__(self, weights, dll=None):
        super().__init__(weights, dll)
        self.basis = colour_basis(self.params)
        self.hidden = np.ascontiguousarray(self.basis, np.float32)
        ptr = ct.c_void_p
        self.lib.applyShot.argtypes = [ptr, ct.c_int, ptr, ptr, ptr]
        self.lib.applyShot.restype = None
        self.lib.keyMoments.argtypes = [ptr]*4
        self.lib.keyMoments.restype = None

    def reset(self):
        super().reset()
        self.readout = self.validation = None

    def step(self, bgr, first=None, *, calibrate=False):
        if self.shape is not None and bgr.shape != self.shape:
            self.reset()
        if self.kind != 'surface' or bgr.shape != SHAPE or bgr.dtype != np.uint8:
            return super().step(bgr, first, calibrate=calibrate)
        if first is not None and (self.last is not None or self.readout is not None):
            raise ValueError('请在切换参考画面前重置')
        if first is not None and calibrate:
            if first.dtype != np.uint8 or first.shape != SHAPE:
                raise ValueError('请提供同时拍摄的 512 × 288 彩色参考')
            self.readout, self.validation = fit(bgr, first, self.basis, self.lib.keyMoments)
            self.shape = bgr.shape
            return first.copy()  # preserve the original seed-frame contract
        if self.readout is None:
            return super().step(bgr, first, calibrate=calibrate)
        full = np.ascontiguousarray(bgr)
        result = np.empty_like(full)
        self.lib.applyShot(full.ctypes.data, full.size // 3, self.hidden.ctypes.data,
                           self.readout.ctypes.data, result.ctypes.data)
        return result
