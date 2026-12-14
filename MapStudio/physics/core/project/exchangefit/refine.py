"""Retreat search with upper/lower-arm costs on top of the sweep oracle."""
from solve import (Path, sys, np, unit, controls, frames, check_source, arm, segment,
                   read, sha, need, save, build, tempfile, oracle)


def length(x):
    return np.linalg.norm(x,axis=-1)


class LocalArm:
    """Two angular tangent coordinates plus the height of the elbow triangle."""
    def __init__(self, points):
        a, b, c = points.transpose(1,0,2)
        self.v = c-a
        self.q = b-a
        self.u = unit(c-a)
        self.r, self.s = length(b-a), length(c-b)
        self.z = length(c-a)
        off = b-a-self.u*((b-a)*self.u).sum(-1,keepdims=True)
        self.height = length(off)
        need(self.height.min() > 1e-4, 'ambiguous elbow')
        self.direction = unit(off)
        # A common frame avoids introducing the mocap's own elbow swivel
        # into the direction in which the wrist travels.
        self.side = unit(np.cross(self.u, np.broadcast_to([0,0,1], self.u.shape)))
        self.up = np.cross(self.u, self.side)
        need(np.all((self.q*self.u).sum(-1)>0) and
             np.all(((self.v-self.q)*self.u).sum(-1)>0), 'unsupported deep elbow fold')

    def encode(self, delta):
        v = self.v+delta
        d = length(v)
        x = (d*d+self.r**2-self.s**2)/(2*d)
        h = np.sqrt(np.maximum(0., self.r**2-x**2))
        p = v*(self.z/(v*self.u).sum(-1))[...,None]
        return np.stack([(p*self.side).sum(-1),(p*self.up).sum(-1),h-self.height],axis=-1)

    def decode(self, encoded):
        h = np.clip(self.height+encoded[...,2], .5, np.minimum(self.r,self.s)-.1)
        x = np.sqrt(self.r**2-h**2)
        d = x+np.sqrt(self.s**2-h**2)
        axis = unit(self.v+encoded[...,0,None]*self.side+encoded[...,1,None]*self.up)
        cross = np.cross(self.u, axis)
        off = self.direction + np.cross(cross, self.direction)
        off += np.cross(cross,np.cross(cross, self.direction))/(1+(self.u*axis).sum(-1,keepdims=True))
        fore = axis*d[...,None]-self.v
        elbow = axis*x[...,None]+off*h[...,None]-self.q
        fore[:,[0,-1]]=0
        elbow[:,[0,-1]]=0
        return fore, elbow


def objective(wrist, elbow):
    def peak(a, order):
        steps = length(np.diff(a, n=order, axis=1))
        return steps.max(1)+.3*steps.mean(1)
    return (peak(wrist,0) + 1.0*peak(wrist,1) + 1.5*peak(wrist,2) +
            .7*peak(elbow,0) + 1.3*peak(elbow,1) + 1.6*peak(elbow,2))


def search(hits, limb, seeds, seed=42, rounds=60):
    rng = np.random.default_rng(seed)
    n = limb.shape[0]
    model = LocalArm(limb)
    ticks = np.arange(n)
    zero = np.zeros((n-1,3))
    affected = np.flatnonzero(hits(ticks[:-1],zero,zero))
    order = sorted(ticks[:-1],key=lambda t:min(abs(affected-t)))

    def clear(values):
        for i in order:
            if hits(i, values[i:i+1], values[i+1:i+2])[0]:
                return False
        return True

    pool = model.encode(np.array(seeds))
    pool[:,[0,-1]]=0
    traces = []
    for r in range(rounds):
        count = 30
        index = rng.integers(len(pool),size=count)
        parents = pool[index]
        amp = rng.uniform(.3,1.,count)*(12.*(.18**(r/rounds)))
        span = rng.uniform(.8,4.,(count,1))
        center = rng.uniform(1,n-2,(count,1))
        window = np.exp(-((ticks-center)/span)**2*.5) * np.sin(np.pi*ticks/(n-1))
        noise = unit(rng.standard_normal((count,3))) * amp[:,None]
        guesses = parents + window[:,:,None]*noise[:,None,:]
        guesses[:6] = parents[:6]*(1-window[:6,:,None]*rng.uniform(0,.3,(6,1,1)))
        guesses[6:10] = parents[6:10] + np.pad(np.diff(parents[6:10],2,axis=1),
                                               ((0,0),(1,1),(0,0))) * .18
        guesses[10:14] = .5*(parents[10:14] + pool[0])
        guesses[:,[0,-1]]=0
        combined = np.concatenate([pool,guesses])
        wrist, elbow = model.decode(combined)
        scores = objective(wrist, elbow)
        selected = []
        for i in np.argsort(scores):
            if len(selected) == 4:
                break
            path = wrist[i]
            if selected and np.min(length(path-wrist[selected]).max(1)) < .75:
                continue
            if i >= len(pool) and (not clear(path) or not clear(path*.98) or not clear(path*1.02)):
                continue
            selected.append(i)
        pool = combined[selected]
        best = selected[0]
        if not traces or traces[-1]['score'] > scores[best]:
            traces.append(dict(iteration=r, score=float(scores[best]),
                               wristMm=float(length(wrist[best]).max()),
                               elbowMm=float(length(elbow[best]).max())))
    best = model.decode(pool)[0][0]
    need(clear(best) and clear(best*.98) and clear(best*1.02), 'invalid final sweep')
    return best, traces


def run(root, host, inputs, out, env, k):
    doc, cue, rows, slots, copyid, _ = controls(root, k)
    src = check_source(host, k, copyid)
    world = read(host/(k+'.world.json'))
    paths, parents = [], []
    for directory in inputs:
        meta = read(directory/(k+'.plan.json'))
        target = directory/(k+'.target.json')
        need(meta['target'] == sha(target) and meta['source'] == src, 'unbound input')
        parents.append(sha(target))
        paths.append(read(target))
    result = paths[0]
    start = cue['frame']
    end = min(len(rows)-1,start+round(doc['fps']*.5))
    clip = slice(start,end+1)
    limb = arm(world, cue, 'giver')[clip]
    seeds = [np.asarray([r['giverDelta'] for r in path['frames'][clip]])*1000 for path in paths]
    data = [f for t,f in frames(root,k,host) if start <= t <= end]
    with oracle(out, segment(data, slots+[4]), env) as test:
        final, trace = search(test, limb, seeds)
    for item, offset in zip(result['frames'][clip],final,strict=True):
        item['giverDelta'] = (offset*.001).tolist()
    path = out/(k+'.target.json')
    save(path,result)
    save(out/(k+'.plan.json'),dict(target=sha(path), source=src, parents=parents, trace=trace))
    print(k,trace[0],trace[-1],flush=True)


if __name__ == '__main__':
    root, host, *inputs = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='refine-',dir=root/'exchangefit'))
    print(out,flush=True)
    env = build(out)
    for k in '01':
        run(root,host,inputs,out,env,k)
