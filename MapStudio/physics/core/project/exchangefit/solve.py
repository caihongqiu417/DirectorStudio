"""Build a removable two-wrist trial, preserving the authored prop and transfer."""
from rays import (np, sys, Path, HERE, tempfile, read, save, need, sha, vec, controls,
                  frames, segment, axes, unit, oracle, build)
from scipy.optimize import minimize
sys.path.insert(0, str(HERE.parents[1] / 'handoff'))
sys.path.insert(0, str(HERE.parent / 'releaseaudit'))
from project_contact import contact_branch, directions
from extract import Mesh, gap, pairs


def triangles(frame, i):
    return np.vstack([np.frombuffer(frame.raw, '<f4', count=count*9, offset=off).reshape(count, 3, 3)
                      for name, count, off in frame.groups[i][2]]).astype(float)


def check_source(base, k, copy):
    item, = [r for r in read(base/'receipt.json') if r['copy'] == copy]
    for name in ('mesh.gz', 'world.json', 'states.json', 'digits.bin'):
        need(sha(base/(k+'.'+name)) == item['files'][name], 'stale '+name)
    return item


def arm(world, cue, role):
    def joints(frame):
        actor, = [a for a in frame['actors'] if a['id'] == cue[role]]
        xyz = {j['name']: vec(j['position']) for j in actor['joints']}
        return [xyz[cue[role+'Hand']+name] for name in ('UpperArm', 'Forearm', 'Hand')]
    return np.array([joints(row) for row in world['frames']])*1000.


def span(arm):
    a, b, c = np.moveaxis(arm, -2, 0)
    u, v = [np.linalg.norm(x, axis=-1) for x in (a-b, b-c)]
    return np.abs(u-v), u+v


def near_target(pair):
    a, b = [np.asarray(t['vertices'])*1000 for t in pair]
    def v(x):
        return b[0]-a[0] + x[0]*(b[1]-b[0]) + x[1]*(b[2]-b[0]) - x[2]*(a[1]-a[0]) - x[3]*(a[2]-a[0])
    result = minimize(lambda x: v(x)@v(x), np.ones(4)*.2, bounds=[(0.,1.)]*4,
                      constraints=dict(type='ineq',fun=lambda x:[1-x[0]-x[1],1-x[2]-x[3]]),
                      method='SLSQP')
    return unit(v(result.x))


def owner_fit(hand, prop, limb):
    # An almost straight arm cannot be extended to close a surface gap.
    # Project the motion into the tangent plane, then restore the exact radius.
    shoulder, elbow, wrist = limb
    v = (wrist-shoulder)*.001
    n = unit(v)
    def sphere(d):
        return unit(v+d)*np.linalg.norm(v)-v
    model = Mesh(prop, ['prop']*len(prop))
    def measure(d):
        return gap(Mesh(hand+d, ['hand']*len(hand)), model, .06)
    z = np.zeros(3)
    g = measure(z)
    if g['mm'] < .22:
        rays = directions(72)
        tangent = unit(rays-(rays@n)[:,None]*n)
        seed, _ = contact_branch([prop], hand, pairs, tangent, .004, .0003)
        need(seed is not None, 'no owner tangent')
        z = sphere(seed)
    elif g['mm'] > 1.45:
        para = near_target(g['witness'])
        lateral = para - (para@n)*n
        z = sphere(.001*lateral*(g['mm']-1.05)/max(.01, lateral@lateral))
    result = measure(z)
    need(.08 < result['mm'] < 1.6 and np.linalg.norm(z)<.006, ('unreachable hold',g['mm'],result['mm']))
    return z*1000


def smoothstep(u):
    s = np.clip(u, 0., 1.)
    return s*s*(3-2*s)


def profiles(n, affected, role):
    first, last = int(affected[0]), int(affected[-1])+1
    ticks = np.arange(n)
    for start, end in ((first, last), (first+1, last-1), (first+1, last-2),
                       (first+2, last-1), (first+2, last-2)):
        start = max(2, start)
        end = min(n-3, end)
        if end < start:
            continue
        for length in (5, 8):
            left = max(0, start-length)
            right = min(n-1, end+length)
            yield np.minimum(smoothstep((ticks-left)/(start-left)), smoothstep((right-ticks)/(right-end)))


def direction_set(basis, role):
    rays = [[1., u, v] for u in (0., -.5, -.9, -1.4, .5, .9)
            for v in (0., -.5, .5, -1., 1.)]
    return unit(np.array(rays) @ basis) * (1 if role else -1)


def free_fit(limb, frame_data, slots, basis, role, where, env, preserve=True):
    n = len(frame_data)
    order = [slots[role], slots[1-role], 4]
    with oracle(where, segment(frame_data, order), env) as hits:
        zero = np.zeros((n-1, 3))
        affected = np.flatnonzero(hits(np.arange(n-1), zero, zero))
        if not len(affected):
            return np.zeros((n,3)), {}
        rays = direction_set(basis, role)
        curves = list(profiles(n, affected, role))
        need(curves, 'no approach window')
        lo, hi = span(limb)
        arm0 = limb[:,2]-limb[:,0]
        initial = np.linalg.norm(arm0, axis=1)
        if preserve and role == 0:
            radial = unit(arm0)
            side = unit(np.cross(radial, basis[2]))
            away = unit(np.cross(side, radial))
            theta = np.arange(32) * (2*np.pi/32)
            flow = side[None,:,:] * np.cos(theta)[:,None,None] + away[None,:,:]*np.sin(theta)[:,None,None]
            paths = (np.array(curves)[:,None,:,None] * flow[None,:,:,:]).reshape(-1,n,3)
        else:
            paths = (np.array(curves)[:,None,:,None]*rays[None,:,None,:]).reshape(-1,n,3)
        paths = np.unique(np.round(paths, 8), axis=0)
        # Keep the best candidates only; a path must be safe across every
        # complete interval, including the unchanged transfer frame.
        rank = list(affected[::-1] if role == 0 else affected)
        rank.extend(t for t in range(n-1) if t not in rank)
        winners = []
        first = None
        trials = 0
        for distance in range(4, 101, 4):
            batch = paths*distance
            if preserve and role == 0:
                batch = np.where(np.any(batch!=0,axis=2,keepdims=True),
                                 unit(arm0+batch)*initial[None,:,None]-arm0, 0.)
            r = np.linalg.norm(arm0+batch, axis=2)
            keep = np.all((r>=lo+.001)&(r<=hi-.001), axis=1)
            batch = batch[keep]
            trials += len(batch)
            for t in rank:
                if not len(batch):
                    break
                active = np.flatnonzero(np.any(batch[:,t:t+2], axis=(1,2)))
                if len(active) < len(batch) and t in affected:
                    batch = batch[active]
                    active = np.arange(len(batch))
                if len(active):
                    accept = np.ones(len(batch), bool)
                    accept[active] = ~hits(t, batch[active,t], batch[active,t+1])
                    batch = batch[accept]
            if len(batch):
                if first is None:
                    first = distance
                for x in batch:
                    speed = np.linalg.norm(np.diff(x,axis=0),axis=1).max()
                    bend = np.abs(np.linalg.norm(arm0+x,axis=1)-initial).max()
                    cost = distance + .45*bend + .6*speed + .012*np.linalg.norm(x)
                    winners.append((float(cost), x))
            if first and distance >= first+4:
                break
        need(winners, ('no clear path', role, affected))
        winners.sort(key=lambda v:v[0])
        for cost, best in winners:
            # Require a small open neighbourhood along the correction ray.
            if not any(hits(np.arange(n-1), best[:-1]*a, best[1:]*a).any() for a in (.98, 1.02)):
                return best, dict(affected=affected.tolist(), trials=trials, safe=len(winners),
                                  score=cost, maxMm=float(np.linalg.norm(best,axis=1).max()))
        raise ValueError('no robust candidate')


def solve(root, host, where, env, k, preserve=True):
    doc, cue, rows, slots, copy, old = controls(root, k)
    receipt = check_source(host, k, copy)
    world = read(host / (k+'.world.json'))
    states = read(host / (k+'.states.json'))['states']
    need([r['row'] for r in states] == rows, 'original controls differ')
    n, switch = len(rows), cue['frame']
    arms = [arm(world, cue, role) for role in ['giver','receiver']]
    delta = np.zeros((2, n, 3))
    stats = []
    # Only the free hand moves in each half of the transfer. A separate
    # tangent correction adjusts the earlier owner's surface, if needed.
    start = max(0, switch - round(.5*doc['fps']))
    finish = min(n-1, switch + round(.5*doc['fps']))
    data = {}
    for t, frame in frames(root, k, host):
        if t < switch:
            delta[0,t] = owner_fit(triangles(frame, slots[0]), triangles(frame, 4), arms[0][t])
        if start <= t <= finish:
            data[t] = frame
    need(not np.any(delta[:,switch]), 'transfer lock')
    basis = axes(rows, slots, cue)
    for role, a, b in [(1, start, switch), (0, switch, finish)]:
        clip = [data[t] for t in range(a,b+1)]
        path, entry = free_fit(arms[role][a:b+1], clip, slots, basis, role, where, env, preserve)
        delta[role,a:b+1] = path
        stats.append(dict(role=role, start=a, end=b, **entry))
        print(k, stats[-1], flush=True)
    target = dict(copy=copy, frames=[dict(tick=t, giverDelta=(delta[0,t]*.001).tolist(),
                       receiverDelta=(delta[1,t]*.001).tolist()) for t in range(n)])
    dest = where/(k+'.target.json')
    save(dest, target)
    save(where/(k+'.plan.json'), dict(target=sha(dest), source=receipt, stats=stats))


if __name__ == '__main__':
    root, host = [Path(v).resolve(strict=True) for v in sys.argv[1:3]]
    where = Path(tempfile.mkdtemp(dir=root/'exchangefit', prefix='fit-'))
    print(where, flush=True)
    env = build(where)
    for k in '01':
        solve(root, host, where, env, k, '--raw' not in sys.argv)
