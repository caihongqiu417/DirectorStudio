"""Train a scene-specific, per-pixel preview from the first 24 of 72 paired frames.

No reference beauty pixel, camera pose, screen position, frame index or concrete
object identifier is available to the estimator at inference time. This is a
CPU experiment on rendered buffers, not a generative video renderer.
"""
import argparse
import hashlib
import json
import os
import platform
import tempfile
import time
from pathlib import Path

# Do not compete with the editor or the local language model for GPU or CPU.
for variable in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[variable] = '1'
import cv2
import numpy as np

cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)
clock = time.perf_counter
TRAIN = range(24)
TEST = range(24, 72)
FEATURES = ['block.R', 'block.G', 'block.B', 'normal.R', 'normal.G', 'normal.B',
            'depth_m/(depth_m+20)', 'id>0', 'id==1', 'id==2']
SHAPES = {'w1': (10, 16), 'b1': (16,), 'w2': (16, 3), 'b2': (3,)}
NAMES = ('block', 'mlp')


def save_json(path, value):
    tmp = path.with_suffix('.partial')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding='utf-8')
    tmp.replace(path)


def unpack(rgb):
    r, g, b = rgb.astype(np.uint32).transpose(2, 0, 1)
    return r | g << 8 | b << 16


def load(root, index, shape, *, surface=False, input_only=False):
    folder = root / 'frames' / f'{index:04d}'
    digest = hashlib.sha256()
    raw = {}
    planes = ('block', 'normal', 'depth', 'id')
    if not input_only:
        planes += ('beauty',)
    if surface:
        planes += ('surface',)
    for name in planes:
        data = (folder / (name + '.png')).read_bytes()
        im = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
        if im is None or im.dtype != np.uint8 or im.shape[:2] != shape or im.ndim != 3 or im.shape[2] not in (3, 4):
            raise ValueError(f'Expected 8-bit RGB(A) {shape} in {folder}/{name}.png')
        # imdecode returns BGR(A), file packing is RGB low byte first.
        raw[name] = np.ascontiguousarray(im[:, :, 2::-1])
        digest.update(data)
    raw['id'] = unpack(raw['id'])
    raw['depth'] = unpack(raw['depth']).astype(np.float32) / 1000
    if input_only:
        return raw
    camera = (folder / 'camera.json').read_bytes()
    digest.update(camera)
    meta = json.loads(camera.decode('utf-8-sig'))
    for name in ('projection', 'cameraToWorld'):
        m = np.asarray(meta[name], np.float64).reshape(4, 4, order='F')
        if not np.isfinite(m).all() or np.linalg.matrix_rank(m) < 4:
            raise ValueError(f'Invalid camera in {folder}')
        raw[name] = m
    raw['hash'] = digest.hexdigest()
    return raw


def features(raw):
    depth, ids = raw['depth'], raw['id']
    x = np.empty((*ids.shape, 10), np.float32)
    x[..., :3] = raw['block'] / np.float32(255)
    x[..., 3:6] = raw['normal'] / np.float32(255)
    x[..., 6] = depth / (depth + 20)
    x[..., 7] = ids > 0
    x[..., 8] = ids == 1
    x[..., 9] = ids == 2
    return x.reshape(-1, 10)


def forward(x, w1, b1, w2, b2):
    h = x @ w1
    h += b1
    np.maximum(h, 0, out=h)
    z = h @ w2
    z += b2
    return h, 1 / (1 + np.exp(-np.clip(z, -80, 80)))


def fit(x, y, rng, steps, batch):
    # Standardisation statistics come only from training pixels. Fold the
    # affine transform into the first layer for the shared inference ABI.
    mean = x.mean(0, dtype=np.float64).astype(np.float32)
    std = x.std(0, dtype=np.float64).astype(np.float32)
    missing = std == 0
    std[missing] = 1
    x = (x - mean) / std
    params = [rng.normal(0, np.sqrt(2 / 10), (10, 16)).astype(np.float32),
              np.zeros(16, np.float32), rng.normal(0, np.sqrt(1 / 16), (16, 3)).astype(np.float32),
              np.zeros(3, np.float32)]
    first = [np.zeros_like(w) for w in params]
    second = [np.zeros_like(w) for w in params]
    loss = []
    for t in range(1, steps + 1):
        idx = rng.integers(len(x), size=batch)
        a, truth = x[idx], y[idx]
        h, out = forward(a, *params)
        # RGB mean squared error and exact derivatives of sigmoid and ReLU.
        dz = (out - truth) * out * (1 - out) * (2 / truth.size)
        dh = (dz @ params[2].T) * (h > 0)
        grads = (a.T @ dh, dh.sum(0), h.T @ dz, dz.sum(0))
        rate = .004 * (1 + np.cos(np.pi * t / steps)) + .0002
        for w, m, v, g in zip(params, first, second, grads):
            m *= .9
            m += .1 * g
            v *= .999
            v += .001 * g * g
            w -= rate * (m / (1 - .9 ** t)) / (np.sqrt(v / (1 - .999 ** t)) + 1e-8)
        if t == 1 or t % 200 == 0 or t == steps:
            loss.append({'step': t, 'batchMSE': float(np.mean((out - truth) ** 2))})
    params[0][missing] = 0
    params[0] /= std[:, None]
    params[1] -= mean @ params[0]
    return params, loss


def train(root, shape, seed, steps, batch, per_frame):
    rng = np.random.default_rng(seed)
    x, y, records = [], [], []
    t0 = clock()
    for i in TRAIN:
        raw = load(root, i, shape)
        pixels = features(raw)
        idx = rng.choice(len(pixels), size=min(len(pixels), per_frame), replace=False)
        x.append(pixels[idx])
        y.append(raw['beauty'].reshape(-1, 3)[idx] / np.float32(255))
        records.append({'index': i, 'sha256': raw['hash'], 'samplePixels': len(idx)})
    x, y = np.concatenate(x), np.concatenate(y)
    t1 = clock()
    params, loss = fit(x, y, rng, steps, batch)
    path = root / 'weights.json'
    save_json(path, {'input': 10, 'hidden': 16, **{name: p.tolist() for name, p in zip(SHAPES, params)}})
    print('Saved', path, flush=True)
    return {'seed': seed, 'steps': steps, 'batch': batch, 'pixels': len(x), 'loadSeconds': t1-t0,
            'fitSeconds': clock()-t1, 'loss': loss, 'frames': records}


def weights(root):
    raw = json.loads((root / 'weights.json').read_text(encoding='utf-8'))
    assert raw['input'] == 10 and raw['hidden'] == 16
    params = [np.array(raw[k], dtype=np.float32) for k in SHAPES]
    if any(w.shape != shape or not np.isfinite(w).all() for w, shape in zip(params, SHAPES.values())):
        raise ValueError('Invalid network weights')
    return params


def predict(root, destination, shape=(270, 480)):
    """Export raw inference for playback or shader comparisons. Never fit."""
    params = weights(root)
    destination.mkdir(parents=True, exist_ok=False)
    for i in (*TRAIN, *TEST):
        frame = load(root, i, shape, input_only=True)
        pred = forward(features(frame), *params)[1]
        rgb = np.rint(pred*255).astype(np.uint8).reshape(*shape, 3)
        ok, data = cv2.imencode('.png', rgb[..., ::-1])
        if not ok:
            raise ValueError(f'Could not encode frame {i}')
        (destination / f'{i:04d}.png').write_bytes(data.tobytes())
    print('Saved predictions', destination)


def same_camera(a, b):
    return all(np.allclose(a[k], b[k], atol=1e-6, rtol=0) for k in ('projection', 'cameraToWorld'))


def reproject(current, prior):
    """Map pixel centres via axial camera depth to the previous view.

    Static-surface check, using one previous projected pixel of depth tolerance
    plus 1 mm for storage rounding. Reject border crossings for bilinear RGB.
    """
    d = current['depth']
    h, w = d.shape
    v, u = np.indices((h, w), dtype=np.float32)
    p = current['projection'].astype(np.float32)
    clip_w = p[3, 3] - p[3, 2] * d
    x = ((2 * (u + .5) / w - 1) * clip_w + p[0, 2] * d - p[0, 3]) / p[0, 0]
    y = ((1 - 2 * (v + .5) / h) * clip_w + p[1, 2] * d - p[1, 3]) / p[1, 1]
    relative = np.linalg.solve(prior['cameraToWorld'], current['cameraToWorld']).astype(np.float32)
    view = np.stack((x, y, -d, np.ones_like(d)), axis=2) @ relative.T
    projection = prior['projection'].astype(np.float32)
    clip = view @ projection.T
    z = -view[..., 2]
    scale = np.maximum(clip[..., 3], 1e-8)
    mapx = (clip[..., 0] / scale + 1) * (w / 2) - .5
    mapy = (1 - clip[..., 1] / scale) * (h / 2) - .5
    valid = ((current['id'] > 0) & (d > 0) & (z > 0) & (mapx >= 0) & (mapx < w-1)
             & (mapy >= 0) & (mapy < h-1))
    ix = np.clip(mapx, 0, w-2).astype(np.int32)
    iy = np.clip(mapy, 0, h-2).astype(np.int32)
    old_id = prior['id'][iy, ix]
    for dx, dy in ((1, 0), (0, 1), (1, 1)):
        valid &= prior['id'][iy+dy, ix+dx] == old_id
    prev_z = cv2.remap(prior['depth'], mapx, mapy, cv2.INTER_LINEAR)
    tol = .001 + 2 * scale / (w * abs(projection[0, 0]))
    visible = valid & (old_id == current['id']) & (np.abs(z-prev_z) <= tol)
    revealed = valid & (old_id > 0) & (old_id != current['id']) & (prev_z > 0) & (z-prev_z > tol)
    return visible, revealed, mapx, mapy


def ssim(a, b):
    # Classic local SSIM of 8-bit luminance, 11-by-11 Gaussian window.
    def blur(x):
        return cv2.GaussianBlur(x, (11, 11), 1.5)
    a, b = [cv2.cvtColor(x, cv2.COLOR_RGB2GRAY).astype(np.float32) for x in (a, b)]
    u, v = blur(a), blur(b)
    c1, c2 = (.01 * 255)**2, (.03 * 255)**2
    score = ((2*u*v+c1) * (2*(blur(a*b)-u*v)+c2) /
             ((u*u+v*v+c1) * (blur(a*a)-u*u+blur(b*b)-v*v+c2)))
    return float(score[5:-5, 5:-5].mean(dtype=np.float64))


def mae(x, mask=None):
    values = x if mask is None else x[mask]
    return float(np.abs(values).mean(dtype=np.float64)) if values.size else None


def scores(raw, names):
    target = raw['beauty'].astype(np.float32)
    ids = raw['id']
    subsets = {'sky': ids == 0, 'terrain': ids == 1, 'water': ids == 2, 'objects': ids > 2}
    boundary = np.zeros_like(ids, bool)
    boundary[:, 1:] |= ids[:, 1:] != ids[:, :-1]
    boundary[1:] |= ids[1:] != ids[:-1]
    subsets['idBoundary'] = boundary
    result = {'counts': {key: int(mask.sum()) for key, mask in subsets.items()}}
    for name in names:
        err = raw[name].astype(np.float32) - target
        result[name] = {'mae': mae(err), 'mse': float(np.mean(err*err, dtype=np.float64)),
                        'ssimY': ssim(raw[name], raw['beauty']),
                        **{key: mae(err, mask) for key, mask in subsets.items()}}
    return result


def weighted(rows, name, field, count):
    selected = [(r[name][field], count(r)) for r in rows if r[name][field] is not None]
    total = sum(n for _, n in selected)
    return sum(v*n for v, n in selected)/total if total else None


def summary(rows, names):
    if not rows:
        return None
    keys = rows[0]['counts']
    out = {'frames': len(rows), 'counts': {k: sum(r['counts'][k] for r in rows) for k in keys}}
    for name in names:
        report = {k: weighted(rows, name, k, lambda r: 1) for k in ('mae', 'mse', 'ssimY')}
        report['psnrDB'] = float(10*np.log10(255**2/report['mse'])) if report['mse'] else None
        for k in keys:
            report[k] = weighted(rows, name, k, lambda r: r['counts'][k])
        out[name] = report
    return out


def temporal(frame, prev, old=None, names=NAMES):
    visible, revealed, mapx, mapy = reproject(frame, prev)
    repeated = np.zeros_like(visible)
    if old is not None:
        repeated = revealed & reproject(frame, old)[0]
    row = {'visible': int(visible.sum()), 'revealed': int(revealed.sum()), 'reappeared': int(repeated.sum())}

    def delta(key):
        before = cv2.remap(prev[key], mapx, mapy, cv2.INTER_LINEAR)
        return frame[key].astype(np.float32) - before

    truth_delta = delta('beauty')
    for name in names:
        err = frame[name].astype(np.float32)-frame['beauty']
        row[name] = {'warpResidual': mae(delta(name)-truth_delta, visible),
                     'revealedMAE': mae(err, revealed), 'reappearedMAE': mae(err, repeated)}
    return row


def temporal_summary(rows, names):
    out = {k: sum(r[k] for r in rows) for k in ('visible', 'revealed', 'reappeared')}
    out['pairs'] = len(rows)
    for name in names:
        out[name] = {}
        for metric, key in [('warpResidual', 'visible'), ('revealedMAE', 'revealed'), ('reappearedMAE', 'reappeared')]:
            out[name][metric] = weighted(rows, name, metric, lambda r: r[key])
    return out


def evaluate(root, shape):
    # Read back serialized float32 weights, matching the client contract.
    params = weights(root)
    # The conventional material pass is a reference method during evaluation
    # only. It is never read by train(), features() or forward().
    surface = (root / 'frames' / f'{TEST.start:04d}' / 'surface.png').is_file()
    names = NAMES + (('surface',) if surface else ())
    training = []
    for i in TRAIN:
        f = load(root, i, shape)
        training.append({k: f[k] for k in ('projection', 'cameraToWorld')})
    reports, adjacent, returns, outbound = [], [], [], {}
    prev = None
    for i in TEST:
        t0 = clock()
        frame = load(root, i, shape, surface=surface)
        pixels = features(frame)
        t1 = clock()
        pred = forward(pixels, *params)[1]
        frame['mlp'] = np.rint(pred*255).astype(np.uint8).reshape(*shape, 3)
        t2 = clock()
        row = scores(frame, names)
        row.update(index=i, sha256=frame['hash'], forwardMs=(t2-t1)*1000,
                   readDecodeFeaturesAndForwardMs=(t2-t0)*1000,
                   trainPoseMatches=[j for j, other in enumerate(training) if same_camera(frame, other)])
        reports.append(row)
        matched = None
        if i < 48:
            outbound[i] = frame
        else:
            # Do not assume a frame number means a revisit. Verify pose and
            # projection. A matched forward sample may also be the last frame.
            match = next((j for j in reversed(outbound) if same_camera(frame, outbound[j])), None)
            if match is not None:
                matched = outbound[match]
                diff = {k: frame[k].astype(np.float32)-matched[k] for k in (*names, 'beauty')}
                returns.append({'frame': i, 'paired': match,
                                'idMismatch': float(np.mean(frame['id'] != matched['id'])),
                                'depthMismatch': float(np.mean(frame['depth'] != matched['depth'])),
                                'normalMAE': mae(frame['normal'].astype(np.float32)-matched['normal']),
                                **{k: mae(v) for k, v in diff.items()},
                                **{k+'Residual': mae(diff[k]-diff['beauty']) for k in names}})
        if prev is not None:
            adjacent.append({'frame': i, **temporal(frame, prev, matched, names)})
        prev = frame
    timings = {}
    for key in ('forwardMs', 'readDecodeFeaturesAndForwardMs'):
        series = [r[key] for r in reports]
        timings[key] = {'first': series[0], 'mean': float(np.mean(series)),
                        'p50': float(np.median(series)), 'p95': float(np.percentile(series, 95)),
                        'offlineFramesPerSecond': len(series)*1000/sum(series)}
    return_summary = {k: float(np.mean([r[k] for r in returns])) for k in returns[0] if k not in ('frame','paired')} if returns else {}
    unseen = [r for r in reports if not r['trainPoseMatches']]
    return {'test': summary(reports, names), 'unseenTrainPoses': summary(unseen, names),
            'outbound': summary(reports[:24], names), 'return': summary(reports[24:], names),
            'temporal': temporal_summary(adjacent, names), 'revisits': {'pairs': len(returns), **return_summary},
            'cpuTimings': timings, 'perFrame': reports, 'perTransition': adjacent, 'revisitPairs': returns}


def run(root, shape=(270, 480), seed=347, steps=2400, batch=2048, per_frame=16384):
    before = clock()
    info = {'inputFeatures': FEATURES, 'width': shape[1], 'height': shape[0],
            'device': {'processor': platform.processor(), 'os': platform.platform(),
                       'python': platform.python_version(), 'numpy': np.__version__, 'opencv': cv2.__version__,
                       'gpu': False, 'blasThreads': 1}}
    info['train'] = train(root, shape, seed, steps, batch, per_frame)
    info['weightsSHA256'] = hashlib.sha256((root/'weights.json').read_bytes()).hexdigest()
    source = root/'sequence.json'
    if source.is_file():
        sequence = json.loads(source.read_text(encoding='utf-8-sig'))
        info['source'] = {k: sequence.get(k) for k in ('format', 'world', 'sha256', 'offlineSeconds')}
        info['source']['manifestSHA256'] = hashlib.sha256(source.read_bytes()).hexdigest()
    info.update(evaluate(root, shape))
    info['totalSeconds'] = clock()-before
    save_json(root / 'evaluation.json', info)
    for name in ('test', 'temporal', 'revisits', 'cpuTimings'):
        print(name, json.dumps(info[name]))
    return info


def self_test():
    # Random inputs exercise byte order, camera layout, repeat views, packed
    # values above 65535, and separation of training data from evaluation.
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        shape = (24, 32)
        rng = np.random.default_rng(12)
        for i in range(72):
            folder = root / 'frames' / f'{i:04d}'
            folder.mkdir(parents=True)
            block = rng.integers(256, size=(*shape, 3), dtype=np.uint8)
            normal = rng.integers(256, size=block.shape, dtype=np.uint8)
            depth = np.full(shape, 131073, np.uint32)
            ids = np.full(shape, 123456, np.uint32)
            ids[:, :4] = 1
            ids[:, -4:] = 2
            target = np.rint(190 - .5*block + .1*normal).astype(np.uint8)
            pack = lambda v: np.stack((v,v>>8,v>>16), axis=2).astype(np.uint8)
            planes = {'block':block,'normal':normal,'beauty':target,'id':pack(ids),'depth':pack(depth)}
            if i in TEST:
                planes['surface'] = target  # Perfect control, unavailable during training.
            for key, data in planes.items():
                (folder/(key+'.png')).write_bytes(cv2.imencode('.png', data[...,::-1])[1].tobytes())
            # Perspective looking down -Z; return cameras retrace the outbound.
            pose = np.eye(4)
            pose[0,3] = .05*(i if i < 48 else 95-i)
            proj = np.array([[1,0,0,0],[0,1,0,0],[0,0,-1,-.2],[0,0,-1,0]])
            save_json(folder/'camera.json', {'projection':proj.flatten('F').tolist(),'cameraToWorld':pose.flatten('F').tolist()})
        sample = load(root, 0, shape)
        assert sample['id'][0,7] == 123456 and abs(float(sample['depth'][0,7])-131.073) < 1e-4
        x = features(sample)
        sample['id'][0,7] = 300
        assert np.array_equal(features(sample), x)
        # A foreground patch in the prior frame must hide the static surface.
        # One screen-pixel camera shift must produce the expected sign and
        # magnitude after backprojection (-viewZ, not Euclidean distance).
        sample['id'][0,7] = 123456
        prior = {**sample, 'id': sample['id'].copy(), 'depth': sample['depth'].copy(),
                 'cameraToWorld': sample['cameraToWorld'].copy()}
        prior['id'][8:16, 8:16] = 5
        prior['depth'][8:16, 8:16] = 90
        prior['cameraToWorld'][0, 3] += 2*float(sample['depth'][0, 0])/shape[1]
        visible, revealed, u, v = reproject(sample, prior)
        assert abs(u[12, 13]-12) < .001 and abs(v[12, 13]-12) < .001
        assert revealed[12, 13] and not visible[12, 13]
        assert visible[12, 20] and not revealed[12, 20]
        same = {**sample, 'mlp': sample['beauty']}
        motion = temporal(same, {**prior, 'mlp': prior['beauty']}, same)
        assert motion['reappeared'] > 0 and motion['mlp']['warpResidual'] == 0
        assert motion['mlp']['reappearedMAE'] == 0
        result = run(root, shape, steps=400, batch=128, per_frame=256)
        assert result['test']['mlp']['mae'] < result['test']['block']['mae']
        assert result['test']['surface']['mae'] == 0
        assert result['unseenTrainPoses']['frames'] == 48
        assert result['revisits']['pairs'] == 24
        assert result['temporal']['visible'] > 0
        output = root/'predictions'
        predict(root, output, shape)
        assert len(list(output.glob('*.png'))) == 72
        rgb = cv2.imdecode(np.frombuffer((output/'0024.png').read_bytes(), np.uint8), cv2.IMREAD_COLOR)[..., ::-1]
        expected = load(root, 24, shape)['beauty']
        assert mae(rgb.astype(np.float32) - expected) == result['perFrame'][0]['mlp']['mae']
        print('Random-buffer self test passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle', nargs='?', type=Path, help='directory containing frames/0000 ... frames/0071')
    parser.add_argument('--self-test', action='store_true')
    parser.add_argument('--predict', type=Path, metavar='NEW_FOLDER',
                        help='save 72 RGB predictions using existing weights without fitting or reading beauty')
    args = parser.parse_args()
    if args.self_test:
        self_test()
    elif args.bundle and args.predict:
        predict(args.bundle, args.predict)
    elif args.bundle:
        run(args.bundle)
    else:
        parser.error('Supply a bundle path or --self-test')
