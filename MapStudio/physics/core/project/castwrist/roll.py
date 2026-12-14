"""Rigid hand preview only. Hold the measured palm pad in place while rolling."""
import gzip
from replay import (np, Rotation, norm, angle, need, load, sys, Path, tempfile, save, sha, vector)
from solve import triangles, gap, Mesh
from measure import Frame
from scipy.optimize import minimize


def normalize(v):
    need(norm(v).min()>1.e-9,'degenerate axis')
    return v/norm(v)[...,None]


def swing(before,after):
    x,y = np.broadcast_arrays(normalize(before),normalize(after))
    return Rotation.from_quat(np.c_[np.cross(x,y),1+(x*y).sum(-1)])


def arm_states(model,t,angles):
    a,e,w,f,uq,eq,hq,pads,axes = model
    center = pads[t]
    roll = Rotation.from_rotvec(np.radians(angles)[:,None]*axes[t])
    wrist = center+roll.apply(w[t]-center)
    axis = normalize(wrist-a[t])
    d = norm(wrist-a[t])
    r,s = norm(e[t]-a[t]),norm(w[t]-e[t])
    x = (r*r-s*s+d*d)/(2*d)
    p = normalize(e[t]-a[t]-axis*((e[t]-a[t])@axis.T)[:,None])
    elbow = a[t]+axis*x[:,None]+p*np.sqrt(np.maximum(0,r*r-x*x))[:,None]
    ok = (d>=abs(r-s)-1.e-5)&(d<=r+s+1.e-5)
    arm = swing(e[t]-a[t],elbow-a[t])*uq[t]
    lower = swing(w[t]-e[t],wrist-elbow)*eq[t]
    hand = roll*hq[t]
    new_bend = angle(wrist-elbow,roll.apply(f[t]-w[t]))
    return dict(elbow=elbow,wrist=wrist,ok=ok,bend=new_bend,
                world=hand.as_quat(),local=(lower.inv()*hand).as_quat(),
                hinge=(arm.inv()*lower).as_quat(),lower=lower.as_quat())


def edge(a,b):
    return np.degrees(2*np.arccos(np.clip(abs(a@b.T),0.,1.)))


def route(model,ticks,step=5.,guard=True):
    grid = np.arange(-150,150.01,step)
    zi, = np.flatnonzero(grid==0.)
    rows = [arm_states(model,t,grid) for t in ticks]
    inc = grid[None,:]-grid[:,None]
    cost = np.full(len(grid),np.inf)
    cost[zi] = 0.
    traces = []
    peaks = {key:max(edge(a[key],b[key])[zi,zi] for a,b in zip(rows,rows[1:]))
             for key in ('world','local','hinge','lower')}
    for a,b in zip(rows,rows[1:]):
        e = cost[:,None]+.25*inc**2
        e[abs(inc)>20.01] = np.inf
        for key,peak in peaks.items():
            turn = edge(a[key],b[key])
            e += .16*turn**2+6.*np.maximum(turn-peak,0.)**2
            if guard:
                e[turn>peak+1.e-6] = np.inf
        for key in ('wrist','elbow'):
            distance = norm(b[key][None,:,:]-a[key][:,None,:])
            if guard:
                e[distance>max(norm(y[key][zi]-x[key][zi]) for x,y in zip(rows,rows[1:]))+.0001] = np.inf
        traces.append(e.argmin(0))
        cost = e.min(0)+.002*grid**2+2.*np.maximum(0.,b['bend']-70.)**2
        cost[~b['ok']] = np.inf
    need(np.isfinite(cost[zi]),'no feasible route')
    seq = [zi]
    for back in traces[::-1]:
        seq.append(back[seq[-1]])
    chosen = np.array(seq[::-1])
    def evaluate(indices):
        held = {key:np.array([row[key][i] for row,i in zip(rows,indices)]) for key in rows[0]}
        measures = dict(bend=held['bend'])
        for key in peaks:
            a = held[key]
            measures[key] = np.r_[0.,np.diag(edge(a[:-1],a[1:]))]
        for key in ('wrist','elbow'):
            a = held[key]
            measures[key+'Move'] = norm(a-np.array([r[key][zi] for r in rows]))
            measures[key+'Step'] = np.r_[0.,norm(np.diff(a,axis=0))]
        return {key:values.tolist() for key,values in measures.items()}
    return grid[chosen],evaluate([zi]*len(ticks)),evaluate(chosen)


def model_for(bones,states,slot):
    h = states[0]['row']['hands'][slot]
    def query(name):
        return bones[h['actor'],h['hand']+name]
    (a,uq),(e,eq),(w,hq),(f,_) = [query(k) for k in ('UpperArm','Forearm','Hand','Middle1')]
    pads = [row['pads'][slot] for row in states]
    need(all(p['calibrated'] for p in pads),'uncalibrated pad')
    return (a,e,w,f,uq,eq,hq,np.array([vector(p['rendered']) for p in pads])*1000.,
            normalize(np.array([vector(p['normal']) for p in pads])))


def mesh(v):
    return Mesh(v,['group']*len(v))


def distance(a,b):
    value = gap(mesh(a),mesh(b),limit=.012)
    return dict(mm=value.get('mm'),lowerMm=value.get('lowerMm'),pairs=value['pairs'])


def pin_surface(root,k,states,ticks,slot,model):
    # Recover the contact from a triangle witness. With an isolated
    # separation the shortest segment is normal to the active features.
    a,e,w,f,upper,lower,hand,pads,axes = model
    anchor,axis = pads.copy(),axes.copy()
    pins = []
    with gzip.open(root/'castinput/host-vmi2oavz'/(k+'.mesh.gz'),'rb') as stream:
        for t,state in enumerate(states):
            sample = Frame(stream,t)
            need(sample.sha==state['geometry'],'bad sample')
            if t not in ticks:
                continue
            contact = gap(mesh(triangles(sample,slot)),mesh(triangles(sample,4)),limit=.002)
            if contact.get('mm',0.)<=.02:
                continue
            x,y = [np.array(a['vertices'])*1000. for a in contact['witness']]
            def at(v,u):
                return v[0]+(v[1:]-v[0]).T@u
            def delta(u):
                return at(x,u[:2])-at(y,u[2:])
            z = minimize(lambda u:delta(u)@delta(u),np.ones(4)/3.,bounds=[(0.,1.)]*4,
                         constraints=dict(type='ineq',fun=lambda u:[1.-sum(u[:2]),1.-sum(u[2:])]),
                         method='SLSQP',options=dict(ftol=1.e-10))
            need(abs(norm(delta(z.x))-contact['mm'])<.003,'unreliable witness')
            anchor[t] = at(x,z.x[:2])
            axis[t] = normalize(delta(z.x))
            if axis[t]@axes[t]<0:
                axis[t] *= -1
            pins.append(t)
    need(pins,'no contact to preserve')
    for t in ticks:
        if t in pins:
            continue
        u = min(pins,key=lambda q:abs(t-q))
        approach = hand[t]*hand[u].inv()
        anchor[t] = w[t]+approach.apply(anchor[u]-w[u])
        axis[t] = approach.apply(axis[u])
    return a,e,w,f,upper,lower,hand,anchor,axis


def case(root,k,out,guard=True,surface=False,step=2.5):
    d,c,bones,states,report = load(root,k)
    ticks = list(range(max(0,c['frame']-c['approach']),min(d['duration'],c['frame']+c['release']+1)))
    results = []
    moving = {}
    for i,item in enumerate(states[0]['row']['hands']):
        if not any(item['actor']==c[r] and item['hand']==c[r+'Hand'] for r in ('giver','receiver')):
            continue
        bend = np.array([report['rows'][t]['hands'][i]['bendDeg'] for t in ticks])
        if max(bend)<=70.:
            continue
        m = model_for(bones,states,i)
        if surface:
            m = pin_surface(root,k,states,ticks,i,m)
        theta,before,after = route(m,ticks,step=step,guard=guard)
        need(max(abs(np.array(before['bend'])-bend))<.002,'reference bend')
        print(k,i,'turns',theta)
        print({name:(round(max(v),3),round(max(after[name]),3)) for name,v in before.items()})
        moving[i] = (theta,m)
        results.append(dict(slot=i,degrees=theta.tolist(),before=before,estimate=after,
                            anchorMm=m[-2][ticks].tolist(),axis=m[-1][ticks].tolist()))
    summary = dict(case=k,copy=report['receipt']['copy'],ticks=ticks,hands=results,geometry=[],preview=True,
                   guard=guard,surface=surface,step=step)
    if moving:
        with gzip.open(root/'castinput/host-vmi2oavz'/(k+'.mesh.gz'),'rb') as f:
            for t,state in enumerate(states):
                src = Frame(f,t)
                need(src.sha==state['geometry'],'wrong triangles')
                if t not in ticks:
                    continue
                j = ticks.index(t)
                geom = [triangles(src,i) for i in range(5)]
                for slot,(angles,m) in moving.items():
                    p = m[-2][t]*.001
                    q = Rotation.from_rotvec(np.radians(angles[j])*m[-1][t])
                    geom[slot] = p+(geom[slot]-p)@q.as_matrix().T
                pairs = {}
                for a in range(4):
                    for b in range(a+1,5):
                        if a in moving or b in moving:
                            pairs[str(a)+'-'+str(b)] = distance(geom[a],geom[b])
                summary['geometry'].append(dict(tick=t,pairs=pairs))
            need(not f.read(1),'extra geometry')
        print(k,'hits',[(r['tick'],z,v['pairs']) for r in summary['geometry']
                         for z,v in r['pairs'].items() if v['pairs']])
        print(k,'cut',summary['geometry'][ticks.index(c['frame'])])
    file = out/(k+'.preview.json')
    save(file,summary)
    return dict(case=k,sha=sha(file),changed=sorted(moving))


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    out = Path(tempfile.mkdtemp(dir=root/'castwrist',prefix='roll-'))
    print(out,flush=True)
    save(out/'summary.json',[case(root,k,out,'--free' not in sys.argv,'--skin' in sys.argv,
                                  5. if '--coarse' in sys.argv else 2.5) for k in '012'])
