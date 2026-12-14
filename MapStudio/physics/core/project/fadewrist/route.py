"""Offline free-arm rehearsal on captured meshes. No engine playback."""
from diagnose import (np, Rotation, Path, need, arm, sha, read_pair, Frame, gzip, sys,
                      norm, read, save, tempfile, angle, smooth, vector, unit)
from rays import oracle, build, segment
from roll import normalize, swing


def solved(chain,path):
    (a,upper),(b,lower),(w,hand) = chain
    r,s,d = norm(b-a),norm(w-b),norm(path-a)
    need(np.all(d>abs(r-s)) and np.all(d<r+s),'limited reach')
    u = normalize(path-a)
    v = normalize(b-a-u*((b-a)*u).sum(-1)[:,None])
    x = (r*r-s*s+d*d)/(2*d)
    e = a+u*x[:,None]+v*np.sqrt(np.maximum(0.,r*r-x*x))[:,None]
    rot = swing(b-a,e-a)
    mid = swing(rot.apply(w-b),path-e)*rot
    return e,rot*upper,mid*lower


def profiles(chain,basis):
    (a,_),(e,_),(w,_) = chain
    n = len(w)
    reach = norm(e-a)+norm(w-e)
    dirs = np.array([[np.sin(theta),np.cos(theta)*np.cos(phi),np.cos(theta)*np.sin(phi)]
                     for theta in np.radians(np.arange(-60,61,20)) for phi in np.radians(np.arange(0,360,15))])@basis
    u = np.linspace(0.,1.,n)[:,None]
    paths = []
    r = (25.*np.arange(1,11)[:,None,None])*dirs[None,:,:]
    for rate in (u,u*u*(3.-2*u)):
        straight = (1-rate)*w[0]+rate*w[-1]
        for shift in [0.,-.3,.3]:
            t = np.clip(u+shift*u*(1.-u)*2.,0.,1.)
            lift = np.sin(t*np.pi)
            lift[[0,-1]] = 0.
            bank = straight+lift*r.reshape(-1,1,3)
            paths.append(bank)
    paths.append(np.array([w]))
    pool = np.concatenate(paths)
    reach_held = norm(pool-a)
    close = abs(norm(e-a)-norm(w-e))
    fit = np.all((reach_held<=reach-.001)&(reach_held>=close+.001),axis=1)
    pool = pool[fit]
    score = norm(np.diff(pool,axis=1)).max(1)+.25*norm(np.diff(pool,axis=1,n=2)).max(1)+.1*norm(pool-w).max(1)
    return pool[score.argsort()]-w


def fit_role(data,rig,states,c,role,slot,partner,where,env,start,end):
    chain = [(p[start:end+1],q[start:end+1]) for p,q in arm(rig,c,role)]
    (a,_),(b,_),(w,_) = chain
    n = len(w)
    q = Rotation.from_quat([states[c['frame']]['row']['rotation'][i] for i in 'xyzw'])
    dirs = q.apply(np.eye(3))
    pool = profiles(chain,dirs)
    baseline = np.zeros((n-1,3))
    frames = data[start:end+1]
    with oracle(where,segment(frames,[slot,partner,4]),env) as collides:
        raw = collides(np.arange(n-1),baseline,baseline)
        order = sorted(range(n-1),key=lambda i:(not raw[i],abs(i+start-c['frame'])))
        for offset in range(0,len(pool),12):
            live = pool[offset:offset+12]
            for t in order:
                hit = collides(np.full(len(live),t),live[:,t],live[:,t+1])
                live = live[~hit]
                if not len(live):
                    break
            if len(live):
                path = live[0]
                need(not collides(np.arange(n-1),path[:-1],path[1:]).any(),'unexpected collision')
                break
        else:
            return None
    for obstacle in (j for j in range(4) if j not in [slot,partner]):
        with oracle(where,segment(frames,[slot,obstacle,4]),env) as collides:
            if collides(np.arange(n-1),path[:-1],path[1:]).any():
                return None
    return path,(np.flatnonzero(raw)+start).tolist()


def compare(rig,c,role,path):
    chain = arm(rig,c,role)
    (a,u),(e,l),(w,h) = chain
    j = rig[c[role],c[role+'Hand']+'Middle1'][0]
    candidate = w+path
    b,up,mid = solved(chain,candidate)
    def metrics(p,k,z,q):
        def turn(r):
            return np.r_[0.,np.degrees((r[1:]*r[:-1].inv()).magnitude())]
        return dict(wristStep=np.r_[0.,norm(np.diff(p,axis=0))],
                    elbowStep=np.r_[0.,norm(np.diff(k,axis=0))],
                    elbowAngle=turn(z.inv()*q),relative=turn(q.inv()*h),bend=angle(p-k,j-w))
    before,after = metrics(w,e,u,l),metrics(candidate,b,up,mid)
    def peak(q):
        return dict(tick=int(np.argmax(q)),value=float(np.max(q)))
    return dict(before={name:peak(q) for name,q in before.items()},after={name:peak(q) for name,q in after.items()},
                shift=peak(norm(path)),elbow=peak(norm(b-e)))


def run(root,k,out,env):
    d,rigs,states,hosts,proof,report = read_pair(root,k)
    rig = rigs[-1]
    states = states[-1]
    c, = d['handoffs']
    if c.get('holdTrack'):
        return
    slots = {role:next(i for i,h in enumerate(states[0]['row']['hands'])
                       if (h['actor'],h['hand'])==(c[role],c[role+'Hand'])) for role in ('giver','receiver')}
    with gzip.open(hosts[-1]/(k+'.mesh.gz')) as stream:
        data = [Frame(stream,t) for t in range(d['duration'])]
        need(not stream.read(1) and all(v.sha==s['geometry'] for v,s in zip(data,states)),'changed frames')
    results = []
    for role in ('receiver','giver'):
        slot = slots[role]
        partner = next(x for x in slots.values() if x!=slot)
        for pad in (0,2,4):
            start,end = ((max(c['carryStart'],c['frame']-c['approach']-pad),c['frame']) if role=='receiver'
                         else (c['frame'],min(c['carryEnd']-1,c['frame']+c['release']+pad)))
            print(k,role,start,end,flush=True)
            hit = fit_role(data,rig,states,c,role,slot,partner,out,env,start,end)
            if hit is None:
                continue
            delta,raw = hit
            path = np.zeros((len(states),3))
            path[start:end+1] = delta
            metrics = compare(rig,c,role,path)
            print(k,role,metrics,flush=True)
            results.append(dict(role=role,slot=slot,window=[start,end],previousIntervals=raw,
                                wristDeltaMm=path.tolist(),metrics=metrics))
            break
    file = out/(k+'.route.json')
    save(file,dict(offline=True,source=proof['fade'],trials=results))
    return dict(case=k,sha=sha(file),roles=[r['role'] for r in results])


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    out = Path(tempfile.mkdtemp(prefix='route-',dir=root/'fadewrist'))
    print(out,flush=True)
    env = build(out)
    save(out/'summary.json',[run(root,k,out,env) for k in '12'])
