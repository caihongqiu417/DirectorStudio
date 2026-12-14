"""Refit only the released hand, on top of a verified handover capture."""
import sys
from pathlib import Path
import copy
import tempfile
import numpy as np
from scipy.optimize import minimize
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'exchangefit'))
from review import native_source, offsets
from solve import (controls, read, check_source, save, sha, need, frames, vec, arm,
                   unit, triangles, gap, Mesh, near_target, oracle, segment, build)


def length(x):
    return np.linalg.norm(x, axis=-1)


def angle(a, b):
    return np.degrees(np.arccos(np.clip((unit(a)*unit(b)).sum(-1), -1., 1.)))


def turn(a, b):
    a, b = unit(a), unit(b)
    dot = (a*b).sum(-1)
    need(dot.min() > -1.+1e-7, 'no unique elbow plane')
    return Rotation.from_quat(np.column_stack([np.cross(a,b), 1+dot]))


def step(q):
    return np.degrees((q[1:]*q[:-1].inv()).magnitude())


class Giver:
    """Same two-bone world-space construction as exchange/solver.mjs, in mm."""
    def __init__(self, world, cue, window):
        self.a, self.b, self.c = arm(world, cue, 'giver')[window].transpose(1,0,2)
        self.r, self.s = length(self.b-self.a), length(self.c-self.b)
        self.axis = unit(self.c-self.a)
        off = self.b-self.a
        off -= self.axis*(self.axis*off).sum(-1,keepdims=True)
        need(length(off).min() > 1e-4, 'straight arm')
        self.pole = unit(off)
        parts = []
        for row in world['frames'][window]:
            actor, = [a for a in row['actors'] if a['id'] == cue['giver']]
            parts.append({v['name']:v for v in actor['joints']})
        side = cue['giverHand']
        self.finger = np.array([vec(p[side+'Middle1']['position']) for p in parts])*1000-self.c
        need(length(self.finger).min() > 1e-4, 'missing bend reference')
        def rotations(name):
            return Rotation.from_quat([[p[side+name]['rotation'][s] for s in 'xyzw'] for p in parts])
        self.upper, self.lower, self.wrist = [rotations(j) for j in ('UpperArm','Forearm','Hand')]

    def measure(self, delta):
        d = self.c+delta
        axis, dist = unit(d-self.a), length(d-self.a)
        x = (self.r**2-self.s**2+dist**2)/(2*dist)
        y = np.sqrt(np.maximum(0., self.r**2-x**2))
        e = self.a + axis*x[:,None] + turn(self.axis,axis).apply(self.pole)*y[:,None]
        upper = turn(self.b-self.a,e-self.a)*self.upper
        lower = turn(self.c-self.b,d-e)*self.lower
        def jumps(v):
            return length(np.diff(v,axis=0))
        return dict(bend=angle(d-e,self.finger), reach=np.minimum(dist-abs(self.r-self.s),self.r+self.s-dist),
                    wrist=length(delta), elbow=length(e-self.b), elbowStep=jumps(e), wristStep=jumps(d),
                    elbowEditStep=jumps(e-self.b), wristEditStep=jumps(delta),
                    upperTurn=step(upper), forearmTurn=step(lower), relativeTurn=step(lower.inv()*self.wrist),
                    wristTurn=step(self.wrist))


def surface(pair, index, move, limit=.006):
    """Interpolate measured vertices. Units here are millimetres except input xyz."""
    i = int(index)
    f = index-i
    a,b = pair[i]
    if f:
        x,y = pair[i+1]
        a = a+(x-a)*f
        b = b+(y-b)*f
    result = gap(Mesh(a+move*.001, ['hand']*len(a)), Mesh(b,['object']*len(b)), limit)
    return result


def sample(path, tick):
    i = int(tick)
    return path[i] if tick == i else path[i]*(1-(tick-i))+path[i+1]*(tick-i)


def refit(giver, original, pair, active, threshold=1.5, goal=2.1, budget=5.):
    """Collect closest-point support planes and optimise their joint smooth path."""
    before = giver.measure(original)
    mask = np.zeros(len(original),bool)
    mask[active] = True
    adjacent = mask[:-1] | mask[1:]
    need(not mask[0] and not mask[-1], 'cannot change endpoints')
    focused = ['elbowStep','wristStep','elbowEditStep','wristEditStep',
               'upperTurn','forearmTurn','relativeTurn']
    cuts, trace = [], []
    def expand(x):
        move = np.zeros_like(original)
        move[active] = x.reshape(-1,3)
        return move
    def permitted(x):
        move = expand(x)
        m = giver.measure(original+move)
        checks = [(before['bend']-m['bend'])[mask]-.001,
                  m['reach'][mask]-.0001, budget-length(move[mask])]
        for key in focused+['wrist','elbow']:
            where = adjacent if key in focused else mask
            checks.append(before[key].max()-.002-m[key][where])
        checks.append([sample(move,t)@normal-offset for t,normal,offset in cuts])
        return np.concatenate(checks)
    def cost(x):
        d = expand(x)
        return (x@x + 1.5*np.square(np.diff(d,axis=0)).sum() +
                3.*np.square(np.diff(d,2,axis=0)).sum())
    times = np.arange(max(1,active[0]-1),active[-1]+1.01,.25)
    solution = np.zeros_like(original)
    for _ in range(10):
        count, low = len(cuts), 100.
        for t in times:
            move = sample(solution,t)
            closest = surface(pair,t,move)
            distance = closest.get('mm',closest.get('lowerMm'))
            low = min(distance, low)
            target = goal if active[0] <= t <= active[-1] else threshold+.03
            if distance < target-.001:
                need(0 < distance and 'witness' in closest, ('intersecting surfaces', t, distance))
                normal = -near_target(closest['witness'])
                cuts.append((float(t),normal, float(target-distance+move@normal)))
        trace.append(dict(cuts=len(cuts),minimumMm=low,maxMovedMm=float(length(solution).max())))
        if count == len(cuts):
            return solution, trace
        result = minimize(cost, solution[active].ravel(), method='SLSQP',
                          constraints=dict(type='ineq',fun=permitted),
                          options=dict(ftol=1e-8,maxiter=100))
        trace[-1].update(message=result.message, slack=float(permitted(result.x).min()))
        need(permitted(result.x).min()>=-1e-5, trace)
        solution = expand(result.x)
    raise ValueError(trace)


def changed_ticks(gaps, threshold=1.5, padding=2):
    released = False
    near = []
    for i,d in enumerate(gaps[1:],1):
        need(np.isfinite(d) and d>0,'invalid released-hand surface')
        if d>threshold:
            released = True
        elif released:
            near.append(i)
    need(not near or near[-1]+1<len(gaps), 'end pose needs review')
    if not near:
        return near, []
    return near, list(range(max(1,near[0]-padding),min(len(gaps)-1,near[-1]+padding+1)))


def inputs(root, k, host, fit, native, proof):
    doc, cue, rows, slots, original, _ = controls(root,k)
    source = check_source(host,k,original)
    target = fit/(k+'.target.json')
    parent = read(target)
    meta = read(fit/(k+'.plan.json'))
    checked = native_source(native,k,source,target,doc)
    captured = check_source(native,k,checked)
    previous = read(proof/(k+'.scan.json'))
    need(parent['copy']==original and previous['copy']==checked and
         previous['target']==sha(target)==meta['target'] and meta['source']==source==previous['source']
         and previous['mode']=='native' and previous['flags']==previous['unresolved']==0,
         'unbound previous evidence')
    start = cue['frame']
    stop = min(len(rows),start+round(doc['fps']*.5)+1)
    clip = slice(start,stop)
    before = offsets(parent,len(rows),start)[clip,0]*1000
    geometry, samples = {}, []
    for t,f in frames(root,k,native,checked):
        need(f.sha==previous['rows'][t]['geometry'],'wrong evidence mesh')
        if start<=t<stop:
            geometry[t-start] = (triangles(f,slots[0]),triangles(f,4))
            samples.extend(segment([f],slots+[4]))
    need(len(geometry)==stop-start,'mesh window')
    giver = Giver(read(host/(k+'.world.json')),cue,clip)
    return (parent,source,sha(target),captured,previous['rows'][clip],before,geometry,giver,start,samples)


def solve(root, k, host, fit, native, proof, out, env):
    parent,source,base,captured,prior,old,geometry,giver,start,samples = inputs(root,k,host,fit,native,proof)
    distances = [r['giver']['skinMm'] for r in prior]
    near, window = changed_ticks(distances)
    active, delta, attempts = [], np.zeros_like(old), []
    if near:
        with oracle(out,samples,env) as hits:
            for end in range(window[-1],near[-1]-1,-1):
                active = [t for t in window if t<=end]
                delta,trace = refit(giver,old,geometry,active)
                bad = {}
                for scale in [1.,.98,1.02]:
                    unsafe = hits(np.arange(len(old)-1),delta[:-1]*scale,delta[1:]*scale)
                    bad[str(scale)] = (start+np.flatnonzero(unsafe)).tolist()
                attempts.append(dict(last=start+end,blockedIntervals=bad,trace=trace))
                if not any(bad.values()):
                    break
            else:
                raise ValueError(attempts)
    result = copy.deepcopy(parent)
    for i in active:
        result['frames'][start+i]['giverDelta'] = ((old[i]+delta[i])*.001).tolist()
    path = out/(k+'.target.json')
    save(path,result)
    save(out/(k+'.plan.json'),dict(source=source,target=sha(path),parent=base,
        capture=captured, near=[start+t for t in near], changed=[start+t for t in active],
        attempts=attempts, additionalMm=delta.tolist(),start=start,
        previous={key:values.tolist() for key,values in giver.measure(old).items()},
        proposal={key:values.tolist() for key,values in giver.measure(old+delta).items()}))
    print(k,attempts,flush=True)


if __name__=='__main__':
    root,host,fit,native,proof = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(dir=root/'farewell',prefix='fit-'))
    print(out,flush=True)
    env = build(out)
    for k in '01':
        solve(root,k,host,fit,native,proof,out,env)
