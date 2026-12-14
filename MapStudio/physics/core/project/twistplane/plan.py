"""Discrete wrist seam and forearm-twist optimisation at fixed world joint positions."""
import copy
from seam import (sys, Path, tempfile, np, Rotation, read, save, sha, need, unit, length, controls,
                  dynamics, shoulder, Giver, temporal_twist, check_source)
from fit import step,velocity


def roll(model,degrees):
    m = copy.copy(model)
    m.lower = Rotation.from_rotvec(unit(m.c-m.b)*np.radians(degrees)[:,None])*m.lower
    return m


def options(model,grid):
    n = len(model.a)
    def matrix(q):
        return np.array(q.as_quat()).reshape(n,len(grid),4)
    def edge(rot):
        q = matrix(rot)
        dot = np.einsum('tij,tkj->tik',q[:-1],q[1:])
        return np.degrees(2*np.arccos(np.clip(abs(dot),0.,1.)))
    def repeat(q):
        return Rotation.from_quat(np.repeat(q.as_quat(),len(grid),axis=0))
    axis = unit(model.c-model.b)
    delta = Rotation.from_rotvec((axis[:,None]*np.radians(grid)[None,:,None]).reshape(-1,3))
    q = delta*repeat(model.lower)
    wrist = q.inv()*repeat(model.wrist)
    elbow = repeat(model.upper).inv()*q
    d = grid[None,:]-grid[:,None]
    twist = temporal_twist(model.lower,model.c-model.b)[:,None,None]+d
    return dict(wrist=edge(wrist),elbow=edge(elbow),forearm=edge(q),twist=abs(twist))


def added(observed,ref):
    return sum(max(0,v-ref.get(k,0)) for k,v in observed.items())


def select(grid,rows,edges,ceiling,lock=True,budget=0.,priority=False,elbowSlack=0.):
    """DAG with a node for each permitted angle, all edges evaluated."""
    delta = grid[None,:]-grid[:,None]
    zero, = np.flatnonzero(grid==0)
    n = len(edges['twist'])+1
    node = np.full((n,len(grid)),np.inf)
    node[:,zero] = 0.
    for r in rows:
        i = r['tick']
        for j,trial in enumerate(r['estimates']):
            damage = added(trial,r['actual'])
            if damage and lock:
                continue
            remaining = added(trial,r['prior'])
            gain = sum(r['actual'].values())-sum(trial.values())
            node[i,j] = grid[j]**2 + 24*damage + (80 if priority else 8)*remaining - .4*gain
    cost = np.broadcast_to(.65*delta**2,edges['twist'].shape).copy()
    cost[:,abs(delta)>5.01] = np.inf
    for name,v in edges.items():
        before = v[:,zero,zero]
        allowed = ceiling if name=='twist' else before.max()+(budget if name=='forearm' or not priority else 0.)
        if name=='elbow':
            allowed += elbowSlack
        cost[v>allowed+1.e-6] = np.inf
        if name!='twist':
            cost += np.maximum(0.,v-before[:,None,None])**2
        else:
            cost += .01*v**4
    current = node[0].copy()
    back = []
    for i,penalty in enumerate(cost):
        nextcost = current[:,None]+penalty
        back.append(nextcost.argmin(0))
        current = node[i+1]+nextcost.min(0)
    if not np.isfinite(current[zero]):
        return None
    chosen = [zero]
    for pick in back[::-1]:
        chosen.append(pick[chosen[-1]])
    return np.array(chosen[::-1])


def assess(model,clav,chosen,grid,rows,upper=None):
    degrees = grid[chosen]
    post = roll(model,degrees)
    if upper is not None:
        post.upper = Rotation.from_rotvec(unit(model.b-model.a)*np.radians(upper)[:,None])*model.upper
    def summary(m):
        fields = dynamics(m,clav)
        fields['forearmSecond'] = np.r_[0.,length(np.diff(velocity(m.lower),axis=0)),0.]
        fields['wristSecond'] = np.r_[0.,length(np.diff(velocity(m.lower.inv()*m.wrist),axis=0)),0.]
        fields['elbowSecond'] = np.r_[0.,length(np.diff(velocity(m.upper.inv()*m.lower),axis=0)),0.]
        return fields
    before,after = summary(model),summary(post)
    need(np.max(abs(after['forearmWorldTwist'][1:]-before['forearmWorldTwist'][1:]-np.diff(degrees)))<.0001,
         'twist response')
    samples = []
    for row in rows:
        t = row['tick']
        guess = row['estimates'][chosen[t]]
        samples.append(dict(tick=t,prior=row['prior'],actual=row['actual'],estimate=guess,
                            added=added(guess,row['actual']),addedVsPrior=added(guess,row['prior']),
                            before=added(row['actual'],row['prior'])))
    metrics = {}
    for name,v in after.items():
        old = before[name]
        metrics[name] = dict(before=float(abs(old).max()),after=float(abs(v).max()),
                             stepIncrease=float((abs(v)-abs(old)).max()),peak=int(abs(v).argmax()),
                             priorValues=old.tolist(),estimatedValues=v.tolist())
    return dict(degrees=degrees.tolist(),metrics=metrics,samples=samples,
                extra=sum(r['added'] for r in samples),remaining=sum(r['addedVsPrior'] for r in samples),
                before=sum(r['before'] for r in samples))


def solve(root,prior,host,grids,out,k):
    doc,cue,rows,slots,src,_ = controls(root,k)
    path = grids/(k+'.seam.json')
    data = read(path)
    stamp = check_source(host,k,sha(host/(k+'.directorpack')))
    need(data['trial']==stamp['copy'] and data['prior']==sha(prior/(k+'.directorpack')) and
         data['source']==sha(host/'covers.json') and data['residualMm']<.005,'grid mismatch')
    world = read(host/(k+'.world.json'))
    model = Giver(world,cue,slice(None))
    clav = shoulder(world,cue)
    old = Giver(read(prior/(k+'.world.json')),cue,slice(None))
    base = temporal_twist(old.lower,old.c-old.b)
    grid = np.array(data['grid'])
    edges = options(model,grid)
    possibilities = {}
    for name,lock,budget in [('guard',True,0.),('freeSeam',False,0.),('extraDegree',True,1.),
                              ('seamGuard',True,0.),('seamPriority',True,.25)]:
        for cap in [abs(base).max(),*np.arange(np.ceil(abs(base).max()*2)/2,10.51,.5)]:
            chosen = select(grid,data['rows'],edges,cap,lock,budget,name.startswith('seam'))
            if chosen is not None:
                break
        need(chosen is not None,'no path')
        m = assess(model,clav,chosen,grid,data['rows'])
        possibilities[name] = m
        print(k,name,round(cap,2),m['extra'],m['before'],m['remaining'],
              [(t,v) for t,v in enumerate(m['degrees']) if v],flush=True)
        for key in ('forearmWorldTwist','wristRelativeStep','elbowRelativeStep','forearmWorldStep',
                    'forearmSecond','wristSecond','elbowSecond'):
            z = m['metrics'][key]
            print(key,round(z['before'],3),round(z['after'],3),round(z['stepIncrease'],3))
    save(out/(k+'.result.json'),dict(copy=stamp['copy'],source=sha(path),priorPeak=float(abs(base).max()),
                                     cases=possibilities))
    save(out/(k+'.twist.json'),dict(copy=stamp['copy'],frames=[
        dict(tick=t,upperRadians=0.,forearmRadians=float(np.radians(a)))
        for t,a in enumerate(possibilities['guard']['degrees'])]))


if __name__=='__main__':
    root,prior,host,grids = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='trial-',dir=root/'twistplane'))
    print(out,flush=True)
    for k in '01':
        solve(root,prior,host,grids,out,k)
