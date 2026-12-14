"""Dynamic programming on signed upper and lower residual twists."""
from pathlib import Path
import copy
import sys
import tempfile
from probe import (np, Rotation, unit, length, inputs, read, save, need, sha, added)
from native import dynamics
from fit import velocity


def axis_rotation(axis,degrees):
    return Rotation.from_rotvec(np.radians(degrees)[:,None]*unit(axis))


def pose(m,angles):
    new = copy.copy(m)
    new.upper = axis_rotation(m.b-m.a,angles[:,0])*m.upper
    new.lower = axis_rotation(m.c-m.b,angles[:,1])*m.lower
    return new


def evaluate(m,clav):
    quantities = dynamics(m,clav)
    for name,q in [('upperWorld',m.upper),('forearmWorld',m.lower),('elbowRelative',m.upper.inv()*m.lower),
                   ('shoulderRelative',clav.inv()*m.upper),('wristRelative',m.lower.inv()*m.wrist)]:
        quantities[name+'Second'] = np.r_[0.,length(np.diff(velocity(q),axis=0)),0.]
    return quantities


def options(row,grid,radius,upper_limit):
    allowed = []
    for j,d in enumerate(grid):
        if abs(d)>1.2:
            continue
        r = row['estimates'][j]
        if added(r,row['ex2']) or added(r,row['ex3']):
            continue
        if abs(d)>0 and any(s!=r for s in row['estimates'][j-radius:j+radius+1]):
            continue
        allowed.append(d)
    need(allowed,'no stable rotations')
    return np.asarray([(v/10.,d) for v in range(-upper_limit,upper_limit+1) for d in allowed])


def layer(m,clav,t,choices):
    u = axis_rotation(m.b[t]-m.a[t],choices[:,0])*m.upper[t]
    l = axis_rotation(m.c[t]-m.b[t],choices[:,1])*m.lower[t]
    return {name:q.as_quat() for name,q in
            [('upperWorldStep',u),('forearmWorldStep',l),('wristRelativeStep',l.inv()*m.wrist[t]),
             ('shoulderRelativeStep',clav[t].inv()*u),('elbowRelativeStep',u.inv()*l)]}


def path(m,clav,data,cap=23.98,radius=3,upper_limit=6,twist_cut=.05,fixed=()):
    base = dynamics(m,clav)
    peaks = {k:abs(v).max() for k,v in base.items()}
    peaks['elbowRelativeStep'] = min(peaks['elbowRelativeStep'],cap)
    peaks['forearmWorldTwist'] -= twist_cut
    n = len(m.a)
    zero = np.zeros((1,2))
    choices = [zero]*n
    for row in data['rows']:
        choices[row['tick']] = options(row,data['grid'],radius,0 if row['tick'] in fixed else upper_limit)
    need(len(choices[0])==len(choices[-1])==1,'fixed end frames')
    best = np.zeros(1)
    previous = layer(m,clav,0,zero)
    back = []
    for t,angles in enumerate(choices[1:],1):
        current = layer(m,clav,t,angles)
        delta = angles[None,:,:]-choices[t-1][:,None,:]
        cost = (delta**2).sum(-1)*2. + best[:,None]
        def guard(name,v):
            over = v-abs(base[name][t])
            cost[(v>peaks[name]+1.e-6)|(over>.75)] = np.inf
            cost[:] += np.maximum(over,0.)**2*.65
        for name,q in current.items():
            dots = np.einsum('ij,kj->ik',previous[name],q)
            guard(name,np.degrees(2*np.arccos(np.clip(abs(dots),0.,1.))))
        for name,j in [('forearmWorldTwist',1),('upperWorldTwist',0),('upperShoulderTwist',0)]:
            guard(name,abs(base[name][t]+delta[:,:,j]))
        back.append(np.argmin(cost,axis=0))
        best = cost.min(0)+np.sum(angles**2,axis=1)
        if not np.isfinite(best).any():
            return None
        previous = current
    route = [0]
    for step in reversed(back):
        route.append(step[route[-1]])
    return np.array([layer[j] for layer,j in zip(choices,reversed(route),strict=True)])


def describe(m,clav,angles):
    baseline = evaluate(m,clav)
    after = evaluate(pose(m,angles),clav)
    result = {}
    for field,x in baseline.items():
        y = after[field]
        inc = abs(y)-abs(x)
        result[field] = dict(before=float(max(abs(x))),after=float(max(abs(y))),
                             peak=int(abs(y).argmax()),increase=float(inc.max()),at=int(inc.argmax()),
                             ex3=x.tolist(),prediction=y.tolist())
    return result


def choose(m,clav,data,fps):
    # The graph enforces pairwise angle limits. If three-frame shoulder
    # acceleration deteriorates, freeze that upper-arm triplet and re-plan.
    target = 576./fps-.02
    attempts = []
    blocked = set()
    for _ in range(len(data['rows'])+1):
        angles = path(m,clav,data,cap=target,fixed=blocked)
        need(angles is not None,'no stable track at requested speed')
        measured = describe(m,clav,angles)
        bad = {key:v for key,v in measured.items() if v['after']>v['before']+1.e-6}
        attempts.append(dict(target=target,fixed=sorted(blocked),increased={
            key:dict(tick=x['peak'],by=x['after']-x['before']) for key,x in bad.items()}))
        if not bad:
            return angles,measured,attempts
        prev = len(blocked)
        for key,v in bad.items():
            need(key in ('upperWorldSecond','shoulderRelativeSecond'),'unresolved increase '+key)
            blocked.update(range(v['peak']-1,v['peak']+2))
        need(len(blocked)>prev,'acceleration not improved')
    raise ValueError('no protected acceleration solution')


def plan(root,grid,k,out):
    old,new,cover,report,m,clav = inputs(root,k)
    file = grid/(k+'.seam.json')
    data = read(file)
    need(data['copy']==report['ex3']['copy'] and data['prior']==report['ex2']['copy']
         and [r['tick'] for r in data['rows']]==report['changed'],'unbound surface')
    angles,measurements,attempted = choose(m,clav,data,report['fps'])
    print(k,attempted,[(j,v.tolist()) for j,v in enumerate(angles) if np.any(v)],flush=True)
    for name,r in measurements.items():
        print(' ',name,round(r['before'],5),round(r['after'],5),round(r['increase'],4),r['at'])
    rows = []
    for r in data['rows']:
        t = r['tick']
        guess = r['estimates'][data['grid'].index(angles[t,1])]
        rows.append(dict(tick=t,ex2=r['ex2'],ex3=r['ex3'],estimate=guess,
                         extra=added(guess,r['ex2']),added=added(guess,r['ex3'])))
    need(not any(v['extra'] or v['added'] for v in rows),'additional crossing')
    proposal = dict(copy=data['copy'],frames=[
        dict(tick=i,upperRadians=float(u),forearmRadians=float(f)) for i,(u,f) in enumerate(np.radians(angles))])
    pathout = out/(k+'.twist.json')
    save(pathout,proposal)
    save(out/(k+'.forecast.json'),dict(kind='preview',source=sha(file),copy=data['copy'],prior=data['prior'],
        attempts=attempted,rows=rows,measurements=measurements,target=sha(pathout)))


if __name__=='__main__':
    root,grid = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='residual-',dir=root/'cufffit'))
    print(out,flush=True)
    for k in '01':
        plan(root,grid,k,out)
