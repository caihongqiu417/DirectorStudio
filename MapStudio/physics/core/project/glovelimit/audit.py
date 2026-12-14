"""Compare either an estimated mesh or an independent host readback to native samples."""
import hashlib
import json
import struct
import subprocess
from contextlib import ExitStack

from limit import (Path, sys, tempfile, read, save, need, sha, quat, np, angle, Rotation, bind,
                   gzip, Frame, GLB, Skin, triangles, archive, root_window, read_clip, sample_set)
from checkglove import tool, DOTNET, apply, Surface, Finger, compare_state, local_error, topology
from replay import change_basis


def decode(item, t, bones, six, window, extended):
    a, b, width = window
    keys = item['joints']
    inside = a - width < t < b + width
    pair = [f'{d}.{j}' for d in range(2) for j in range(3)]
    expect = pair if (a <= t <= b or (inside and extended)) else []
    if inside:
        expect += ['2.0', '3.0', '4.0']
    need(item['tick'] == t and [key['id'] for key in keys] == expect, 'invalid key list')
    if a <= t <= b:
        need(keys[:6] == six['frames'][t]['joints'], 'grip changed')
    result = {}
    for key in keys:
        d, j = map(int, key['id'].split('.'))
        for name in ('before', 'delta'):
            obj = key[name]
            need(set(obj) == set('xyzw') and abs(sum(v*v for v in obj.values())-1.) < 1e-5,
                 'invalid quaternion')
        q = quat(key['delta'])
        need(angle(quat(key['before']).inv() * bones[d][j][2]) < .001 and angle(q) < 90,
             'pose mismatch')
        result.setdefault(d, [Rotation.identity()]*3)[j] = q
    return result


def relocate(sk, x, ch, q, y):
    errors = []
    for sign in [-1., 1.]:
        basis = np.diag([sign, 1., 1.])
        world = Rotation.from_euler('yxz', [113., -32., 17.], degrees=True).as_matrix() @ basis
        offset = np.array([-4., .6, 3.])
        _, _, _, moved = change_basis(sk, x, ch, q, world, basis, offset)
        errors.append(float(1000 * np.linalg.norm(moved - (y @ world.T + offset), axis=1).max()))
    return max(errors)


def sample(sk, labels, ref, t, prior, current, before, results):
    # Interior times interpolate world vertices. Keep the original reference
    # triangles to reject adjacency consistently, including split UV seams.
    for u in ([.25, .5, .75, 1.] if before is not None else [1.]):
        older, trial = prior, current
        if u < 1.:
            older = before[0] * (1-u) + prior*u
            trial = before[1] * (1-u) + current*u
        a = sample_set(sk, labels, ref, older)
        b = sample_set(sk, labels, ref, trial)
        results.append(dict(tick=t-1+u, prior=a, now=b))


def summary(window, samples, rows):
    a, b, w = window
    hold = [s for s in samples if a <= s['tick'] <= b]
    ends = [s for s in samples if s['tick'] % 1 == 0 and a-w < s['tick'] < b+w and s not in hold]
    def increased(fn):
        return [s['tick'] for s in samples if fn(s['now']) > fn(s['prior'])]
    return dict(samples=len(samples), hold=len(hold),
                activeCross=max(s['now']['cross'] for s in hold),
                activeFold=max(len(s['now']['folds']) for s in hold),
                edge=[[s['tick'], s['prior']['cross'], s['now']['cross']] for s in ends],
                moreFolds=increased(lambda r: len(r['folds'])),
                morePalm=increased(lambda r: r['palm']), moreCuff=increased(lambda r: r['cuff']),
                moreCross=increased(lambda r: r['cross']),
                flags=sum(len(r['flags']) for r in rows),
                minimumMm=min(m['mm'] for r in rows for m in r['closest']),
                padErrorMm=max(r['padErrorMm'] for r in rows),
                patchErrorMm=max(r['patchErrorMm'] for r in rows),
                mirrorMm=max(r['mirrorMm'] for r in rows),
                peakStep=max(r['peakStep'] for r in rows),
                peakNeighbor=max(r['peakNeighbor'] for r in rows),
                vertexErrorMm=max(r.get('vertexErrorMm', 0.) for r in rows),
                localErrorDeg=max(r.get('localErrorDeg', 0.) for r in rows))


def validate(report):
    window, rows, samples = report['window'], report['rows'], report['samples']
    a, b, w = window
    need([s['tick'] for s in samples] == [i/4 for i in range(4*(a-w), 4*(b+w)+1)],
         'missing surface samples')
    need(len(rows) == report['frames'] and report['reversed'] == report['frames'], 'timeline')
    for i, row in enumerate(rows):
        need(row['tick'] == i and len(row['closest']) == 10 and not row['flags'], 'sweep')
        if not a-w < i < b+w:
            need(row['geometry'] == row['source'], 'original pose changed')
        if report['native']:
            need(report['receipt'] and row['nativePadShiftMm'] < .01
                 and row['vertexErrorMm'] < .01 and row['localErrorDeg'] < .001, 'native pose')
    metrics = summary(window, samples, rows)
    need(metrics == report['summary'], 'stale summary')
    need(metrics['peakStep'] < 9 and metrics['peakNeighbor'] < 27, 'step or joint limit')
    need(metrics['mirrorMm'] < 1e-7 and metrics['vertexErrorMm'] < .01
         and metrics['localErrorDeg'] < .001, 'prediction or relocation')
    need(metrics['minimumMm'] > 0 and metrics['padErrorMm'] < .01
         and metrics['patchErrorMm'] < .01, 'grip changed')
    need(not metrics['activeCross'] and not metrics['moreFolds'], 'same hand regression')
    need(not (metrics['morePalm'] or metrics['moreCuff'] or metrics['moreCross']),
         'other surface regression')
    need(not any(old < new for t, old, new in metrics['edge']), 'transition regression')


def audit(root, fit, k, out, env, host=None):
    base, pair, native, asset, states, actor, slot, cue, report, labels, six, nine, check = read_clip(root, k)
    plan = read(fit / (k + '.target.json'))
    meta = read(fit / (k + '.plan.json'))
    bind(plan, base, k, cue, report)
    window = root_window(six, cue)
    a, b, width = window
    need(list(window) == meta['window'] and meta['source'] == check['source']
         and meta['prior'] == check['target'] and meta['capture'] == sha(native / 'receipt.json')
         and meta['target'] == sha(fit / (k + '.target.json')), 'unbound variant')
    if host:
        receipt = read(host / 'receipt.json')
        for ext in ['mesh.gz', 'states.json', 'target.json', 'directorpack', 'digits.bin', 'world.json']:
            name = k + '.' + ext
            need(sha(host / name) == receipt['files'][name], 'unverified readback')
        need(sha(host / (k + '.target.json')) == meta['target']
             and sha(host / (k + '.directorpack')) == plan['copy']
             and sha(host / (k + '.digits.bin')) == plan['source']['digits.bin'], 'wrong native source')
        observed = read(host / (k + '.states.json'))['states']
        need(len(observed) == len(states), 'partial readback')
    source = host or base
    cmd = [DOTNET / 'dotnet.exe', out / 'measure.dll',
           source / (k + '.states.json'), source / (k + '.digits.bin')]
    rows, samples, reverse = [], [], []
    previous = None
    last = [Rotation.identity()] * 15
    with ExitStack() as stack:
        prior = stack.enter_context(gzip.open(native / (k + '.mesh.gz'), 'rb'))
        stream = stack.enter_context(gzip.open(host / (k + '.mesh.gz'), 'rb')) if host else None
        proc = stack.enter_context(subprocess.Popen(cmd, cwd=out, env=env, stdin=subprocess.PIPE,
                                                   stdout=subprocess.PIPE))
        try:
            for t, f in archive(base, k, states, report):
                former = Frame(prior, t)
                need(former.sha == check['rows'][t]['geometry'], 'prior geometry')
                if t == 0:
                    sk = Skin(GLB(asset), actor(t), cue['giverHand'], f, slot)
                ref = triangles(f, slot)
                x, ch = sk.pose(actor(t), ref)
                item = plan['frames'][t]
                q = decode(item, t, ch, six, window, meta['edge'])
                rotations = [v for d in range(5) for v in q.get(d, [Rotation.identity()] * 3)]
                row = dict(tick=t, source=f.sha, peakStep=max(angle(u.inv() * v) for u, v in zip(last, rotations)),
                           peakNeighbor=max(map(angle, rotations[6:])), patchErrorMm=0.)
                last = rotations
                y = sk.forward(x, ch, q)[0]
                row['mirrorMm'] = relocate(sk, x, ch, q, y)
                apply(f, slot, y[sk.indices])
                h = triangles(f, slot)
                predicted = hashlib.sha256(f.raw).hexdigest()
                if not q:
                    need(f.sha == predicted, 'unexpected change')
                old = triangles(former, slot)
                active = f
                if stream:
                    active = Frame(stream, t)
                    need(active.sha == observed[t]['geometry'], 'unverified native frame')
                    topology(f, active, slot, bool(q))
                    row['nativePadShiftMm'] = compare_state(states[t], observed[t], slot)
                    row['localErrorDeg'] = local_error(states[t], observed[t], item['joints'])
                    actual = triangles(active, slot)
                    row['vertexErrorMm'] = float(1000*np.linalg.norm(h - actual, axis=2).max())
                    h = actual
                row['geometry'] = hashlib.sha256(active.raw).hexdigest()
                proc.stdin.write(struct.pack('<i', len(active.raw)))
                proc.stdin.write(active.raw)
                proc.stdin.flush()
                result = json.loads(proc.stdout.readline())
                need(result['tick'] == t and len(result['closest']) == 10, 'incomplete sweep')
                hands = result['hands']
                row.update(closest=result['closest'], checks=result['checks'], flags=result['flags'],
                           palmMm=[p['padMm'] for p in hands], renderedMm=[p['renderPadMm'] for p in hands],
                           skinMm=[p['skinMm'] for p in hands])
                oldhand = check['rows'][t]['hand']
                row['padErrorMm'] = max(abs(hands[slot][name] - oldhand[name])
                                        for name in ('padMm', 'renderPadMm'))
                if t in six['active']:
                    surface = Surface(triangles(active, 4))
                    row['patchMm'] = [Finger(sk, x, ch, labels, d).measure(h, surface)['patch'] for d in [0, 1]]
                    row['oldPatchMm'] = [v['now']['patch'] for v in check['rows'][t]['fingers']]
                    row['patchErrorMm'] = max(abs(u-v) for u, v in zip(row['patchMm'], row['oldPatchMm']))
                if a-width <= t <= b+width:
                    sample(sk, labels, ref, t, old, h, previous, samples)
                    previous = old, h
                    if t in six['active'] or not a <= t <= b:
                        r = samples[-1]['now']
                        print(k, t, 'cross', r['cross'], 'fold', len(r['folds']),
                              'patch', row.get('patchMm'), flush=True)
                apply(f, slot, ref)
                need(hashlib.sha256(f.raw).hexdigest() == f.sha, 'undo mismatch')
                reverse.append((ref, h if not stream else y[sk.indices].astype('<f4').astype(float)))
                rows.append(row)
            need(not prior.read(1) and (not stream or not stream.read(1)), 'trailing samples')
            proc.stdin.close()
            need(proc.wait() == 0, 'all-pairs reader failed')
        except BaseException:
            proc.kill()
            raise
    for t in reversed(range(len(reverse))):
        ref, compare = reverse[t]
        x, ch = sk.pose(actor(t), ref)
        q = decode(plan['frames'][t], t, ch, six, window, meta['edge'])
        y = sk.forward(x, ch, q)[0]
        need(np.array_equal(y[sk.indices].astype('<f4'), compare), 'reverse seek')
    metrics = summary(window, samples, rows)
    record = dict(copy=plan['copy'], target=meta['target'], prior=meta['prior'],
                  native=bool(host), receipt=sha(host / 'receipt.json') if host else None,
                  frames=len(states), reversed=len(reverse), window=window,
                  slot=slot, summary=metrics, rows=rows, samples=samples)
    save(out / (k + '.audit.json'), record)
    print(k, metrics, flush=True)
    return record


if __name__ == '__main__':
    root, fit, *extra = [Path(s).resolve(strict=True) for s in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='native-' if extra else 'check-', dir=root / 'glovelimit'))
    print(out, flush=True)
    env = tool(out)
    results = [audit(root, fit, k, out, env, *extra) for k in '01']
    save(out / 'summary.json', [r['summary'] for r in results])
    for result in results:
        validate(result)
