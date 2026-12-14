"""Offline orientation-only reconstruction of the stationary handoff path."""
from pathlib import Path
import json
import zipfile
import sys
import tempfile
from scipy.optimize import least_squares

sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'collarcheck'))
from inspect_collar import (np, Rotation, norm, angle, turns, peak, stats, unpack, read,
                            need, sha, save, check_source)


def vector(v):
    return np.asarray([v[axis] for axis in 'xyz'],float)


def euler(v):
    return Rotation.from_euler('zxy',vector(v)[[2,0,1]],degrees=True)


def unit(v):
    need(norm(v)>1.e-8,'degenerate vector')
    return v/norm(v)


def align(u,v):
    u,v = unit(u),unit(v)
    xyz = np.cross(u,v)
    need(u@v>-.99999999,'opposite inputs')
    return Rotation.from_quat([*xyz,1.+u@v])


def smooth(w):
    a = min(max(w,0.),1.)
    return a*a*(3.-2.*a)


def envelope(p,j,t):
    need(not j['curve'],'authored curve not supported')
    f = t-p['start']-max(0,j['delayFrames'])
    rise,hold,fade = p['fadeIn'],p['hold'],p['fadeOut']
    if not 0<=f<rise+hold+fade:
        return 0.
    if f<rise:
        return smooth(f/rise)*p['weight']
    if f<rise+hold:
        return p['weight']
    return (1.-smooth((f-rise-hold+1.)/max(1,fade)))*p['weight']


def move(a,b,p,target):
    """TwoBoneIK.Solve for full weight, with the captured non-degenerate pole."""
    r,s = norm(b-a),norm(p-b)
    axis = unit(target-a)
    d = np.clip(norm(target-a),abs(r-s)+.01,r+s-.01)
    pole = b-a-axis*(axis@(b-a))
    need(norm(pole)>np.sqrt(2.),'needs an external pole')
    x = (r*r-s*s+d*d)/(2*d)
    elbow = a+axis*x+unit(pole)*np.sqrt(max(0.,r*r-x*x))
    first = align(b-a,elbow-a)
    net = align(first.apply(p-b),a+axis*d-elbow)*first
    return elbow,net


class Stationary:
    def __init__(self,d,bones,role):
        c, = d['handoffs']
        self.c = c
        self.role = role
        self.actor, = [a for a in d['actors'] if a['id']==c[role]]
        self.side = c[role+'Hand']
        self.t = c['frame']
        self.lo,self.hi = self.t-c['approach'],self.t+c['release']
        self.rest = self.hi if role=='giver' else self.lo
        need(0<=self.lo<self.hi<d['duration'] and c['fixedPoint'] and c['bodyWeight']==0,
             'not a fixed two-hand pose')
        action, = [a for a in self.actor['actions'] if a['start']<=self.lo and
                   a['start']+a['length']>self.hi and a['speed']==0]
        def bone(name):
            return bones[c[role],self.side+name]
        self.a,self.upper = bone('UpperArm')
        self.b,self.lower = bone('Forearm')
        self.w,self.hand = bone('Hand')
        self.finger = bone('Middle1')[0]-self.w
        normal = np.cross(self.finger[self.rest],(bone('Little1')[0]-bone('Index1')[0])[self.rest])
        self.localFinger = self.hand[self.rest].inv().apply(self.finger[self.rest])
        prop, = [p for p in d['props'] if p['id']==c['prop']]
        q = euler(prop['rotation'])
        def socket(which):
            s, = [v for v in prop['sockets'] if v['id']==c[which+'PalmSocket']]
            return s
        off = vector(socket(role)['position'])-vector(socket('giver')['position'])
        self.target = (vector(c['worldPoint'])+q.apply(off*vector(prop['scale'])))*1000.
        self.face = -unit(q.apply(vector(socket(role)['forward'])/vector(prop['scale'])))
        h = self.hand[self.rest].inv().apply(unit(normal))
        # Only the sign of the rig palm normal is calibrated at the handover.
        self.localNormal = h*np.sign(self.hand[self.t].apply(h)@self.face)
        need(self.hand[self.t].apply(self.localNormal)@self.face>.99999,'no surface normal constraint')

    def raw(self,t,basis,pose_scale=1.,second_scale=1.):
        r = self.rest
        u,l,h = self.upper[r],self.lower[r],self.hand[r]
        order = [self.side+k for k in ('UpperArm','Forearm','Hand')]
        delta = [Rotation.identity() for _ in order]
        for p in self.actor['poses']:
            for j in p['joints']:
                if j['joint'] not in order:
                    continue
                ix = order.index(j['joint'])
                strength = pose_scale if p['start']<=self.t else second_scale
                w = strength*envelope(p,j,t)
                dq = Rotation.from_rotvec(euler(j['degrees']).as_rotvec()*w)
                axis = basis[ix]
                delta[ix] = delta[ix]*axis*dq*axis.inv()
        a = self.a[r]
        up = u*delta[0]*u.inv()
        mid = up*l*delta[1]*l.inv()
        b = a+up.apply(self.b[r]-a)
        return a,b,b+mid.apply(self.w[r]-self.b[r]),mid*h*delta[2]

    def predict(self,t,basis,pose_scale=1.,second_scale=1.,surface=True):
        a,b,w,hand = self.raw(t,basis,pose_scale,second_scale)
        blend = smooth((t-self.lo)/(self.t-self.lo)) if t<=self.t else smooth((self.hi-t)/(self.hi-self.t))
        palm_offset = hand.apply(.55*self.localFinger)
        _,swing = move(a,b,w+palm_offset,self.target)
        reaching = swing*hand
        contact = align(reaching.apply(self.localNormal),self.face)*reaching if surface else reaching
        step = (hand.inv()*contact).as_rotvec()
        result = hand*Rotation.from_rotvec(blend*step)
        return hand,reaching,contact,result


def load(root,k):
    folder = root/'castinput'
    host = folder/'host-vmi2oavz'
    series = folder/'series-b8n580o5'
    need(sha(host/'receipt.json')=='b1a4463fe704a31b0d0dcae2b8e4253105989f835608fc4396877b4b70630f52'
         and sha(series/'series.json')=='ae04f651db49867c003e7a1ac90c349de3754589fd5f727be7ee597d47a7cb0f','capture anchor')
    selection = read(series/'series.json')
    rec = selection['records'][int(k)] if isinstance(selection['records'],list) else selection['records'][k]
    pack = host/(k+'.directorpack')
    source = check_source(host,k,sha(pack))
    report = series/'report-9_tjucfo'/(k+'.json')
    result = read(report)
    need(rec['copy']==source['copy']==sha(host/(k+'-saved.directorpack')) and result['receipt']==source
         and sha(report)==rec['report'] and selection['report']==report.parent.name,'different report')
    d = json.loads(zipfile.ZipFile(pack).read('project.director'))
    c, = d['handoffs']
    need(not c['missOnPurpose'] and c['frame']==source['frame'] and source['duration']==d['duration']
         and d['fps']==source['fps'],'different action')
    world = read(host/(k+'.world.json'))
    bones = unpack(world,d['duration'])
    states = read(host/(k+'.states.json'))['states']
    need(len(states)==len(result['rows'])==d['duration'] and
         all(r['tick']==t==states[t]['row']['tick'] for t,r in enumerate(result['rows'])),'wrong timing')
    return d,c,bones,states,result


def calibrate(m):
    # Fit three constant anatomical basis rotations on every third sample.
    # The two high-risk samples in this capture remain held out.
    train = np.arange(m.lo+1,m.hi+1,3)
    probe = [t for t in range(m.lo,m.hi+1) if t not in train]
    yaw = Rotation.from_euler('y',m.actor['yaw'],degrees=True)
    initial = np.stack([(q[m.rest].inv()*yaw).as_rotvec() for q in (m.upper,m.lower,m.hand)]).flatten()
    def basis(v):
        return Rotation.from_rotvec(v.reshape(-1,3))
    def error(v,ticks):
        axes = basis(v)
        return np.array([(m.hand[t].inv()*m.predict(t,axes)[3]).as_rotvec() for t in ticks])
    fit = least_squares(lambda v:error(v,train).flatten(),initial,max_nfev=50)
    e = float(np.degrees(norm(error(fit.x,probe))).max())
    need(e<.15,'orientation model too far from capture')
    return basis(fit.x),dict(train=train.tolist(),heldOut=probe,maxErrorDeg=e,
                             axes=basis(fit.x).as_quat().tolist())


def ablate(m):
    axes,audit = calibrate(m)
    window = slice(m.lo,m.hi+1)
    i = m.t-m.lo
    fore = m.w[window]-m.b[window]
    records = {}
    for key,p,q,face in [('fitted',1.,1.,True),('withoutApproachPose',0.,1.,True),
                         ('withoutReturnPose',1.,0.,True),('withoutBothPoses',0.,0.,True),
                         ('withoutNormal',1.,1.,False),('withoutNormalOrPoses',0.,0.,False)]:
        values = [m.predict(t,axes,p,q,face) for t in range(m.lo,m.hi+1)]
        hand = Rotation.from_quat([v[3].as_quat() for v in values])
        bend = angle(hand.apply(m.localFinger),fore)
        step = np.r_[0.,turns(hand[1:],hand[:-1])]
        raw,reach,goal,_ = values[i]
        a,b,w,_ = m.raw(m.t,axes,p,q)
        records[key] = dict(cutRawBend=float(angle(w-b,raw.apply(m.localFinger))),
                            cutBendOnCapturedForearm=float(bend[i]),cutNormalCorrection=float(turns(reach,goal)),
                            peakStep=float(max(step)),peakTick=int(step.argmax()+m.lo),
                            first=m.lo,bendOnCapturedForearm=bend.tolist(),worldStep=step.tolist())
    return dict(calibration=audit,trials=records)


def lower_bound(a,e,w,f):
    axis = w-a
    u = axis/norm(axis)[:,None]
    radial = e-a-u*(u*(e-a)).sum(-1)[:,None]
    shift = np.arctan2(-(f*np.cross(u,radial)).sum(-1),-(f*radial).sum(-1))
    best = abs(angle(axis,f)-angle(axis,w-e))
    return best,np.degrees(shift),2*norm(radial)*abs(np.sin(.5*shift))


def scan(root,k,out):
    d,c,bones,states,report = load(root,k)
    head = dict(copy=report['receipt'],cut=c['frame'],fps=d['fps'],title=d['title'],hands=[])
    for j,h in enumerate(states[0]['row']['hands']):
        who,side = h['actor'],h['hand']
        sample = stats(bones,dict(giver=who,giverHand=side))
        observed = [r['hands'][j] for r in report['rows']]
        err = {}
        for key,name in [('bend','bendDeg'),('wristWorldStep','worldDeg'),('wristRelativeStep','relativeDeg')]:
            err[key] = float(max(abs(sample[key]-np.array([r[name] for r in observed]))))
        err['storedBend'] = float(max(abs(sample['bend']-np.array([s['row']['hands'][j]['bend'] for s in states]))))
        need(max(err.values())<.002,('inconsistent bone data',k,j,err))
        a,e,w,f,v = [bones[who,side+n][0] for n in ('UpperArm','Forearm','Hand','Middle1','Index1')]
        index = angle(w-e,v-w)
        floor,turn,shift = lower_bound(a,e,w,f-w)
        n = c['frame']
        hand = dict(actor=who,side=side,slot=j,error=err,cut=dict(
            elbow=e[n].tolist(),wrist=w[n].tolist(),middle=f[n].tolist(),indexBend=float(index[n]),
            wristToMiddleMm=float(norm(f[n]-w[n])),bend=float(sample['bend'][n]),
            padMm=observed[n]['padMm'],skinMm=observed[n]['skinMm'],
            floor=float(floor[n]),turnToFloorDeg=float(turn[n]),elbowToFloorMm=float(shift[n])),
            peaks={name:peak(q) for name,q in sample.items()},
            data={name:q.tolist() for name,q in sample.items() if name in
                  ('bend','wristWorldStep','wristRelativeStep','forearmWorldStep','elbowRelativeStep')})
        hand['data'].update(indexBend=index.tolist(),floor=floor.tolist())
        print(k,j,'cut',round(hand['cut']['bend'],3),'peaks',
              [(v,round(hand['peaks'][v]['value'],3),hand['peaks'][v]['tick'])
               for v in ['bend','wristWorldStep','wristRelativeStep']])
        for role in ['giver','receiver']:
            if c['fixedPoint'] and c[role]==who and c[role+'Hand']==side and c[role+'PalmSocket']:
                hand['orientationStudy'] = ablate(Stationary(d,bones,role))
                study = hand['orientationStudy']
                print('held out',study['calibration']['maxErrorDeg'])
                for name,v in study['trials'].items():
                    print(name,*(round(v[q],3) for q in ('cutRawBend','cutNormalCorrection',
                          'cutBendOnCapturedForearm','peakStep','peakTick')))
        head['hands'].append(hand)
    filename = out/(k+'.audit.json')
    save(filename,head)
    return dict(case=k,copy=head['copy']['copy'],sha=sha(filename))


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    home = root/'castwrist'
    home.mkdir(exist_ok=True)
    destination = Path(tempfile.mkdtemp(dir=home,prefix='replay-'))
    print(destination,flush=True)
    save(destination/'summary.json',[scan(root,k,destination) for k in '012'])
