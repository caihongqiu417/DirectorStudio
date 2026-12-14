"""Geometric limits at a measured shoulder and wrist, per authored tick."""
from pathlib import Path
import sys
import tempfile
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'armplane'))
sys.path.insert(0,str(HERE.parent/'twistplane'))
from fit import controls,read,save,sha,check_source,need,Giver,step,angle,length,unit,Rotation
from native import parse_project,dynamics,shoulder


def bend_for_distance(r,s,d):
    return np.degrees(np.arccos(np.clip((d*d-r*r-s*s)/(2*r*s),-1.,1.)))


def reach(r,s,fold_degrees):
    return np.sqrt(np.maximum(0,r*r+s*s+2*r*s*np.cos(np.radians(fold_degrees))))


def minimum_adjustment(r,s,d,cap):
    """Smallest max radial displacement when either endpoint distance may change.

    Each tick's attainable bend is an interval. Intersect it with what can be
    reached from the preceding interval at the permitted rate. The reverse
    pass provides a witness, not an animation or a new pack.
    """
    def allowed(radius):
        low = bend_for_distance(r,s,d+radius)
        high = bend_for_distance(r,s,np.maximum(0.,d-radius))
        for t in range(1,len(low)):
            low[t] = max(low[t],low[t-1]-cap)
            high[t] = min(high[t],high[t-1]+cap)
            if low[t]>high[t]:
                return None
        witness = bend_for_distance(r,s,d)
        for t in range(len(low)-1,-1,-1):
            if t<len(low)-1:
                low[t] = max(low[t],witness[t+1]-cap)
                high[t] = min(high[t],witness[t+1]+cap)
            witness[t] = np.clip(witness[t],low[t],high[t])
        return witness
    lo,hi = 0.,float((r+s).max())
    for _ in range(55):
        mid = (lo+hi)*.5
        if allowed(mid) is None:
            lo = mid
        else:
            hi = mid
    w = allowed(hi+1e-8)
    need(w is not None and abs(np.diff(w)).max()<cap+1e-7,'bad reach witness')
    delta = reach(r,s,w)-d
    need(abs(delta).max()<=hi+1e-6,'radial bound')
    return dict(peakMm=hi,deltaMm=delta.tolist(),fold=w.tolist())


def capture(root,latest,twists,poles,k):
    doc,cue,rows,slots,copy,_ = controls(root,k)
    pack = latest/(k+'.directorpack')
    stamp = check_source(latest,k,sha(pack))
    _,tape = parse_project(pack,'EX2')
    twist,pole = twists/(k+'.twist.json'),poles/(k+'.pole.json')
    need(tape['source']==copy and tape['plan']==sha(pole) and tape['calibration']==dict(
         axis=sha(twist),base=read(twist)['copy']),'wrong intervention')
    world = read(latest/(k+'.world.json'))
    need(world['checkedReverse']==doc['duration']==len(world['frames']),'reverse missing')
    return doc,cue,stamp,Giver(world,cue,slice(None)),shoulder(world,cue)


def evaluate(m,fps):
    d = length(m.c-m.a)
    fold = bend_for_distance(m.r,m.s,d)
    reference = angle(m.b-m.a,m.c-m.b)
    need(np.max(abs(fold-reference))<1.e-7,'fold inconsistent with captured length')
    local = step(m.upper.inv()*m.lower)
    fixed = abs(np.diff(fold))
    # Each arm's bind-axis direction in its own bone frame. Any measurable
    # variations count against, never in favour of, a bound on local rotation.
    u = unit(m.upper.inv().apply(m.b-m.a))
    f = unit(m.lower.inv().apply(m.c-m.b))
    slack = angle(u[:-1],u[1:])+angle(f[:-1],f[1:])
    bound = np.maximum(0,fixed-slack)
    need(np.all(local>=bound-1.e-6),'frame-axis convention')
    t = int(fixed.argmax()+1)
    tests = []
    for limit in (12.,18.,24.,28.):
        goal = np.clip(fold[t],fold[t-1]-limit,fold[t-1]+limit)
        offset = float(reach(m.r[t],m.s[t],goal)-d[t])
        tests.append(dict(maxDegPerFrame=limit,freezePriorMoveNextMm=offset,
                          bothEnds=minimum_adjustment(m.r,m.s,d,limit)))
    return dict(tick=t,fromDeg=float(fold[t-1]),toDeg=float(fold[t]),
                foldStepDeg=float(fixed[t-1]),jointStepDeg=float(local[t-1]),
                observedAxisVariationDeg=float(slack[t-1]),jointBoundDeg=float(bound[t-1]),
                peakLocalStepDeg=float(local.max()),peakFixedFoldDeg=float(fixed.max()),
                maxJointGainDeg=float(local.max()-bound.max()),fps=fps,tests=tests,
                reachMm=d.tolist(),upperMm=m.r.tolist(),lowerMm=m.s.tolist(),fold=fold.tolist(),
                localStep=local.tolist(),jointBound=bound.tolist())


if __name__=='__main__':
    root,latest,twists,poles = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='bounds-',dir=root/'arcbound'))
    print(out,flush=True)
    for k in '01':
        doc,cue,stamp,m,parent = capture(root,latest,twists,poles,k)
        values = evaluate(m,doc['fps'])
        save(out/(k+'.json'),dict(capture=stamp,**values))
        print(k,{a:b for a,b in values.items() if not isinstance(b,list)})
        for test in values['tests']:
            print(test['maxDegPerFrame'],test['freezePriorMoveNextMm'],test['bothEnds']['peakMm'])
