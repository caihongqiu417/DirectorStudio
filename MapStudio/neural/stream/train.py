"""Fit a four-step recurrent appearance network from paired view sequences."""
import argparse
import hashlib
import time
from temporal import Aligner, FORMAT, SHAPES, describe, head, Path, json, cv2, np
from temporal import RESIDUAL, LOCAL, proxy, carrier

LENGTH = 4


def examples(root, kind, count, rng, version):
    align = Aligner()
    hashes, samples = [], []
    # Half of the clips use neighbouring viewpoints. The rest move along
    # translated crops from a single view to cover small inter-frame motion.
    for style in ('orbit', 'crop'):
        window = []
        for i in range(count):
            folder = root / 'frames' / f'{i:04d}'
            if style == 'orbit' or i % LENGTH == 0:
                src, dst = [(folder / (k + '.png')).read_bytes() for k in (kind, 'beauty')]
                source, target = [cv2.imdecode(np.frombuffer(b, np.uint8), 1) for b in (src, dst)]
                if style == 'orbit':
                    hashes.append(hashlib.sha256(src + dst).hexdigest())
                else:
                    shift = rng.integers(-5, 6, size=2)
                    window.clear()
            bgr, truth = source, target
            if style == 'crop':
                y, x = 16 + (i % LENGTH)*shift
                h, w = source.shape[:2]
                bgr, truth = [p[y:y+h-32, x:x+w-32] for p in (source, target)]
            if rng.random() < .5:
                bgr = cv2.imdecode(cv2.imencode('.jpg', bgr, [1, 94])[1], 1)
            if version != FORMAT:
                bgr, truth = proxy(bgr), proxy(truth)
            features, gray, tex = describe(bgr, version == LOCAL)
            current = gray, tex, bgr
            if window:
                xy, gates, valid = align.match(current, previous)
                ix, iy = np.rint(xy).astype(np.int32).transpose(2, 0, 1)
                link = np.where(valid > 0, iy * gray.shape[1] + ix, 0).ravel()
            else:
                gates = np.zeros((*gray.shape, 6), np.uint8)
                valid = np.zeros(gray.shape, np.uint8)
                link = np.zeros(gray.size, np.int32)
            previous = current
            window.append((np.concatenate((features, gates, valid[..., None], truth), axis=2).reshape(-1, 22), link))
            if len(window) < LENGTH:
                continue
            idx = rng.integers(gray.size, size=8192)
            chain = []
            for pixels, link in reversed(window):
                chain.append(pixels[idx])
                idx = link[idx]
            samples.append(np.stack(chain[::-1]))
            window.pop(0)
    return np.concatenate(samples, axis=1), hashes


def train(data, rng, steps, scale, stability):
    x, g, mask, y = np.split(data.astype(np.float32), (12, 18, 19), axis=2)
    mask /= 255
    y /= 255
    baseline = x[:, :, :3] * (scale / 255)
    params = [rng.normal(0, np.sqrt(1/s[0]), s).astype(np.float32) if len(s) == 2 else np.zeros(s, np.float32)
              for s in SHAPES]
    stats = []
    for a in (x, g):
        mu = a.mean((0, 1), dtype=np.float64).astype(np.float32)
        sd = np.maximum(a.std((0, 1), dtype=np.float64).astype(np.float32), 1)
        a -= mu
        a /= sd
        stats.append((mu, sd))
    m, v = [[np.zeros_like(p) for p in params] for _ in range(2)]
    logs = []
    batch = 512
    for step in range(1, steps+1):
        idx = rng.integers(x.shape[1], size=batch)
        a, b = x[:, idx].reshape(-1, 12), g[:, idx].reshape(-1, 6)
        truth, valid = y[:, idx], mask[:, idx]
        skip = baseline[:, idx]
        hx, base = head(a, *params[:4])
        hg, gate = head(b, *params[4:])
        gate = gate.reshape(LENGTH, batch, 1)
        alpha = gate * valid
        base = base.reshape(LENGTH, batch, 3)
        # Truncated backpropagation through a motion-aligned sequence.
        # The first state is sometimes an aligned colour keyframe.
        anchor = rng.random((batch, 1)) < .25
        out = base.copy()
        out[0] = np.where(anchor, truth[0], base[0])
        for t in range(1, LENGTH):
            out[t] += alpha[t] * ((out[t-1]-skip[t-1])-(base[t]-skip[t]))
        err = out-truth
        delta = err[1:]-err[:-1]
        # Robust reconstruction plus error of inter-frame changes.
        d = err / np.sqrt(err*err + .05**2)
        dt = .45 * valid[1:] * delta / np.sqrt(delta*delta + .03**2)
        d[1:] += dt
        d[:-1] -= dt
        dg = np.zeros_like(gate)
        # Penalise path dependence on a second arrival at the same view.
        # Do not pull a supplied colour keyframe back to the cold start.
        diff = out-base
        loop = stability * (~anchor) * diff / np.sqrt(diff*diff + .03**2)
        d += loop
        for t in reversed(range(1, LENGTH)):
            dg[t] = (d[t]*((out[t-1]-skip[t-1])-(base[t]-skip[t]))).sum(1, keepdims=True)*valid[t]
            d[t-1] += d[t]*alpha[t]
            d[t] *= 1-alpha[t]
        d[0] *= ~anchor
        d -= loop
        grads = []
        for inputs, hidden, pred, grad, w in ((a, hx, base, d, params[2]), (b, hg, gate, dg, params[6])):
            dz = (grad*pred*(1-pred)/out.size).reshape(-1, w.shape[1])
            dh = (dz @ w.T) * (hidden > 0)
            grads.extend((inputs.T @ dh, dh.sum(0), hidden.T @ dz, dz.sum(0)))
        rate = .004*(1+np.cos(np.pi*step/steps)) + .0002
        for p, ma, va, grad in zip(params, m, v, grads):
            ma *= .9
            ma += .1 * grad
            va *= .999
            va += .001 * grad**2
            p -= rate * (ma/(1-.9**step)) / (np.sqrt(va/(1-.999**step))+1e-8)
        if step == 1 or step % 250 == 0 or step == steps:
            logs.append(dict(step=step, batchMAE=float(np.abs(err).mean()*255),
                             gate=float(alpha[1:].mean())))
    for i, (mu, sd) in zip((0, 4), stats):
        params[i] /= sd[:, None]
        params[i+1] -= mu @ params[i]
    return params, logs


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--count', type=int, default=24)
    parser.add_argument('--steps', type=int, default=2500)
    parser.add_argument('--mode', choices=('rgb', 'broad', 'local'), default='local')
    parser.add_argument('--stability', type=float, default=.24)
    args = parser.parse_args()
    args.dest.mkdir(parents=True, exist_ok=False)
    for kind in ('surface', 'block'):
        rng = np.random.default_rng(347)
        start = time.perf_counter()
        version = {'rgb':FORMAT, 'broad':RESIDUAL, 'local':LOCAL}[args.mode]
        data, hashes = examples(args.source, kind, args.count, rng, version)
        params, log = train(data, rng, args.steps, 0 if version == FORMAT else carrier(kind), args.stability)
        model = {'format': version, 'pass': kind, 'params': [p.tolist() for p in params]}
        (args.dest / (kind+'.json')).write_text(json.dumps(model, allow_nan=False), encoding='utf8')
        info = dict(trainFrameSHA256=hashes, seed=347, seconds=time.perf_counter()-start,
                    stability=args.stability, loss=log)
        (args.dest / (kind+'-train.json')).write_text(json.dumps(info, indent=2), encoding='utf8')
        print(kind, info['seconds'], log[-1], flush=True)
