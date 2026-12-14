"""Bounded variants for a serialised local hand preview. No engine needed."""
import copy
import itertools
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'glovefit'))
from solveglove import (setup, read, sha, save, need, archive, Skin, GLB, triangles,
                        axes, rotation, angle, as_object, quat, Rotation, root_window,
                        near, np, gzip, Frame, bind, intersections, segment_lengths)
from checkglove import joint_changes, indices, describe


def blend(a, b, u):
    return a * Rotation.from_rotvec((a.inv() * b).as_rotvec() * u)


def feather(t, first, last, width):
    u = max(0., 1. - max(first - t, t - last, 0) / width)
    return u * u * (3. - 2. * u)


def read_clip(root, k):
    """Require the original six joints and a matching native nine-joint capture."""
    base, pair, asset, states, actor, slot, cue, report, labels, six = setup(root, k)
    native = root / 'glovehost/host-9gzz8fgl'
    receipt = read(native / 'receipt.json')
    evidence = root / 'glovefit/native-yklaj2in'
    check = read(evidence / (k + '.check.json'))
    nine = read(native / (k + '.target.json'))
    bind(nine, base, k, cue, report)
    for ext in ['target.json', 'states.json', 'mesh.gz', 'directorpack', 'digits.bin']:
        name = k + '.' + ext
        need(sha(native / name) == receipt['files'][name], 'unverified glove sample')
    need(check['target'] == sha(native / (k + '.target.json')) and check['native']
         and check['mesh'] == sha(native / (k + '.mesh.gz'))
         and check['source'] == sha(pair / (k + '.target.json')), 'wrong previous result')
    return base, pair, native, asset, states, actor, slot, cue, report, labels, six, nine, check


def sample_set(sk, labels, reference, h):
    ij = indices(h, reference, labels, True)
    x, y = ij.T
    same = labels[x] == labels[y]
    exposed = np.isin(np.arange(len(labels)), sk.exposed)
    crossover = exposed[x] != exposed[y]
    palm = (labels[x] == 0) | (labels[y] == 0)
    folded = ij[same & ~crossover].tolist()
    different = ij[~same & ~palm].tolist()
    return dict(folds=folded, cross=len(different), palm=int((~same & palm).sum()),
                cuff=int((same & crossover).sum()),
                foldLineMm=segment_lengths(h, folded)[0],
                crossLineMm=segment_lengths(h, different)[0])


def influence(sk, faces):
    verts = np.unique(sk.indices[np.asarray(faces, dtype=int)])
    weights = {}
    for d, chain in enumerate(sk.fingers):
        for j, bone in enumerate(chain):
            w = (sk.weights[verts] * (sk.ids[verts] == bone)).sum(1)
            if w.max() > 0:
                weights[f'{d}.{j}'] = [float(w.min()), float(w.mean()), float(w.max())]
    return weights


def render(sk, row, edits=None):
    x, b, q, ref = row
    return sk.forward(x, b, q if edits is None else edits)[0][sk.indices]


def pose(q, d, v):
    return {**q, d: [v, *q[d][1:]]}


def variants(ax, before):
    # All angles in degrees. Only one neighbour MCP may move away from its base.
    options = []
    values = [range(0, 17, 2), range(-16, 17, 4), range(-14, 15, 2)]
    for key in itertools.product(*values):
        q = rotation(ax, key)
        if angle(q) <= 22:
            options.append((angle(before.inv() * q) + .25 * angle(q), key))
    return [key for _, key in sorted(options)]


def fit_fold(sk, labels, data, problems, window):
    """Only intervene on an increase over the two-finger reference."""
    if not problems:
        return None
    a, b, _ = window
    peak = max(problems, key=lambda t: len(problems[t]))
    first, last = min(problems), max(problems)
    weights = influence(sk, problems[peak])
    roots = [d for d in (2, 3, 4) if f'{d}.0' in weights]
    need(roots, 'fold not controlled by neighbour roots')
    d = max(roots, key=lambda i: weights[f'{i}.0'][1])
    exposed = np.isin(np.arange(len(labels)), sk.exposed)
    masks = [np.flatnonzero((labels == i) & ~exposed) for i in range(6)]
    bad = np.unique(labels[np.asarray(problems[peak])])
    need(len(bad) == 1 and not exposed[np.asarray(problems[peak])].any(),
         'requires a single clothed digit')
    pairs = [(bad[0], bad[0]), (d, d+1)]
    if d < 4:
        pairs.append((d+1, d+2))
    width = min(first - a, b - last, 4)
    need(width >= 3, 'no time for a gradual hand adjustment')
    _, bone, edits, _ = data[peak]
    options = variants(axes(sk, bone, d), edits[d][0])
    order = [peak, *(t for t in problems if t != peak)]
    for count, key in enumerate(options, 1):
        for t in order:
            x, ch, q, ref = data[t]
            h = render(sk, data[t], pose(q, d, rotation(axes(sk, ch, d), key)))
            if any(near(h, ref, masks[i], masks[j], .00002) for i, j in pairs):
                break
        else:
            break
    else:
        raise ValueError('no bounded root rotation')
    rejected = {}
    for t, row in data.items():
        x, ch, q, ref = row
        if not q:
            continue
        candidate = rotation(axes(sk, ch, d), key)
        if not a <= t <= b:
            # Negative control: force the new root throughout the old ramp.
            w = 1 - max(a - t, t - b, 0) / window[2]
            h = render(sk, row, pose(q, d, blend(Rotation.identity(), candidate, w)))
            rejected[t] = sample_set(sk, labels, ref, h)
        u = feather(t, first, last, width)
        if u > 0:
            q[d][0] = blend(q[d][0], candidate, u)
    return dict(peak=peak, affected=list(problems), weights=weights, root=d,
                step=[first, last, width], key=key, tried=count, forcedRamp=rejected)


def edge_cost(sk, labels, row, q, d):
    """Score the two affected adjacent glove seams. Full check is separate."""
    h = render(sk, row, q)
    cloth = ~np.isin(np.arange(len(labels)), sk.exposed)
    ids = [np.flatnonzero((labels == i) & cloth) for i in range(6)]
    hits = []
    for i in (d, d+1):
        if i < 5:
            hits.extend(intersections(row[3], h, ids[i], ids[i+1]))
    return len(hits), segment_lengths(h, hits)[0]


def edge_fit(sk, labels, data, window, check, extend=False, partial=False):
    """Change only neighbouring roots, preserving both endpoints and grip timing."""
    a, b, span = window
    work = [j for n, step in [(a, -1), (b, 1)] for j in range(n+step, n+step*span, step)]
    # Negative control only. Advancing the thumb/index pose brought its transient
    # self-fold forward, despite an improved integer frame.
    for t in (work if extend else []):
        boundary = a if t < a else b
        q = data[t][2]
        # The nearest endpoint is a very small thumb/index pose. Reject large ones.
        for d in (0, 1):
            q[d] = data[boundary][2][d].copy()
            need(max(map(angle, q[d])) < 4., 'unsafe endpoint pose')
    # A glove-only filter can miss adjacent exposed skin at the first quarter.
    # The older filter is retained as a deliberately rejected control.
    mask = np.flatnonzero((labels >= 2) & ~np.isin(np.arange(len(labels)), sk.exposed)
                         if partial else labels > 0)
    def mesh(t, q=None):
        return render(sk, data[t], q)[mask].astype('<f4').astype(float)
    def counts(i, left, right):
        ref = data[i][3][mask]
        part = labels[mask]
        return [len(indices((1.-u)*left+u*right, ref, part)) for u in (.25, .5, .75)]
    if partial:
        originals = {i: mesh(i) for i in data}
        caps = {i: counts(i, originals[i-1], originals[i]) for i in data if i-1 in data}
    else:
        caps = {i: [m['pairs'] for m in check['rows'][i]['quarter']] for i in data if i-1 in data}
    def safe(t, q):
        h = mesh(t, q)
        for i, left, right in [(t, mesh(t-1), h), (t+1, h, mesh(t+1))]:
            if any(new > old for new, old in zip(counts(i, left, right), caps[i], strict=True)):
                return False
        return True
    for order in [work, list(reversed(work))]:
        for t in order:
            x, ch, q, ref = data[t]
            for d in [4, 3, 2]:
                current = q[d][0]
                best = (*edge_cost(sk, labels, data[t], q, d), 0.)
                choice = current
                for axis, amount in itertools.product(axes(sk, ch, d), (-3., -1.5, 1.5, 3.)):
                    v = current * Rotation.from_rotvec(axis * amount, degrees=True)
                    if any(angle(v.inv() * data[j][2].get(d, [Rotation.identity()])[0]) > 8.99
                           for j in (t-1, t+1)):
                        continue
                    cost = (*edge_cost(sk, labels, data[t], pose(q, d, v), d), abs(amount))
                    if cost < best and (extend or safe(t, pose(q, d, v))):
                        best, choice = cost, v
                q[d][0] = choice


def write_joints(plan, data, states):
    for t, (_, _, edits, _) in data.items():
        if not edits:
            continue
        row = plan['frames'][t]
        before = {j['id']: j['rotation'] for j in states[t]['fingers']['joints']}
        existing = {j['id']: j for j in row['joints']}
        keys = []
        for d in sorted(edits):
            for j, v in enumerate(edits[d][:3 if d < 2 else 1]):
                name = f'{d}.{j}'
                if name in existing and angle(quat(existing[name]['delta']).inv() * v) < 1e-8:
                    keys.append(existing[name])
                else:
                    keys.append(dict(id=name, before=before[name], delta=as_object(v)))
        row['joints'] = keys


def build(root, out, k, edge=True, extend=False, partial=False):
    base, pair, native, asset, states, actor, slot, cue, report, labels, six, nine, check = read_clip(root, k)
    window = root_window(six, cue)
    a, b, span = window
    data, problems, observations = {}, {}, []
    with gzip.open(pair / (k + '.mesh.gz'), 'rb') as src, gzip.open(native / (k + '.mesh.gz'), 'rb') as dest:
        pair_states = read(pair / (k + '.states.json'))['states']
        for t, f in archive(base, k, states, report):
            p, n = Frame(src, t), Frame(dest, t)
            need(p.sha == pair_states[t]['geometry'] and n.sha == check['rows'][t]['geometry'],
                 'unmatched native surface')
            if not a - span <= t <= b + span:
                continue
            if not data:
                sk = Skin(GLB(asset), actor(t), cue['giverHand'], f, slot)
            ref = triangles(f, slot)
            x, ch = sk.pose(actor(t), ref)
            q = joint_changes(nine['frames'][t], six['frames'][t], ch, t, window)
            data[t] = x, ch, q, ref
            m = sample_set(sk, labels, ref, triangles(p, slot))
            h = sample_set(sk, labels, ref, triangles(n, slot))
            observations.append(dict(tick=t, pair=m, prior=h))
            if a <= t <= b and len(h['folds']) > len(m['folds']):
                problems[t] = h['folds']
        need(not src.read(1) and not dest.read(1), 'unexpected trailing sample')
    adjustment = fit_fold(sk, labels, data, problems, window)
    if edge:
        edge_fit(sk, labels, data, window, check, extend, partial)
    plan = copy.deepcopy(nine)
    write_joints(plan, data, states)
    target = out / (k + '.target.json')
    save(target, plan)
    save(out / (k + '.plan.json'), dict(source=check['source'], prior=check['target'],
         capture=sha(native / 'receipt.json'), comparisons=observations,
         window=window, edge=extend, optimizeTransitions=edge, adjustment=adjustment, target=sha(target)))
    print(k, adjustment, flush=True)


if __name__ == '__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    out = Path(tempfile.mkdtemp(prefix='fit-', dir=root / 'glovelimit'))
    print(out, flush=True)
    for k in '01':
        build(root, out, k, '--keep-edges' not in sys.argv, '--failed-early-grip' in sys.argv,
              '--failed-glove-only' in sys.argv)
