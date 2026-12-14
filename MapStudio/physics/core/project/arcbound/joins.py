"""Find elbow poses that clear increases in the measured wrist seam."""
from bounds import (sys,Path,tempfile,np,Rotation,read,save,sha,check_source,controls,
                    Giver,length,angle,unit,need,dynamics,shoulder,capture)
from fit import turn, pose, step, velocity
from seam import Seam,pairs,contacts,count
from plan import added


def sweep(m,t,theta,fore,upper):
    """Angles describe the complete pose at t relative to the third pass."""
    p,u,v = np.broadcast_arrays(*[np.radians(np.atleast_1d(x)) for x in (theta,upper,fore)])
    n = np.broadcast_to(m.axis[t],(len(p),3))
    a,b,c = m.a[t],m.b[t],m.c[t]
    e = a+Rotation.from_rotvec(n*p[:,None]).apply(b-a)
    def swing(x,y,r):
        return Rotation.from_rotvec(unit(y)*r[:,None])*turn(np.broadcast_to(x,y.shape),y)
    upper = swing(b-a,e-a,u)*m.upper[t]
    lower = swing(c-b,c-e,v)*m.lower[t]
    return e,upper,lower


def surface(s,i,r):
    a = s.trial[i]
    diff = (r.as_matrix()-s.new.lower[i].as_matrix())@s.coeff
    p = a+diff.T.reshape(a.shape)
    x,y = p[:s.count],p[s.count:]
    ids = list(pairs(x,y,0.))
    if not ids:
        return {},0.
    j,k = [np.concatenate(q) for q in zip(*ids)]
    residual = max(s.err[j].max(),s.err[k+s.count].max())
    result = contacts(*count(x,y,j,k),s.labels)
    return result,float(residual)


def pack(m,clav):
    info = dynamics(m,clav)
    for name,q in [('upper',m.upper),('lower',m.lower),('wristLocal',m.lower.inv()*m.wrist),
                   ('elbowLocal',m.upper.inv()*m.lower)]:
        info[name+'Accel'] = np.r_[0.,length(np.diff(velocity(q),axis=0)),0.]
    return info


def one_frame(base,elbow,upper,lower,t):
    import copy
    m = copy.copy(base)
    m.b = base.b.copy()
    m.b[t] = elbow
    m.upper = Rotation.from_quat(base.upper.as_quat())
    m.lower = Rotation.from_quat(base.lower.as_quat())
    m.upper[t] = upper
    m.lower[t] = lower
    return m


def verify(root,prior,host,latest,twists,poles,cover,wrist,k):
    doc,cue,stamp,m,clav = capture(root,latest,twists,poles,k)
    proof = read(wrist/(k+'.wrist.json'))
    need(proof['receipt']==stamp and proof['summary']['differing']==[],'wrong measured seam')
    s = Seam(root,prior,host,cover,k)
    s.verify()
    p = read(poles/(k+'.pole.json'))
    u = read(twists/(k+'.twist.json'))
    third = Giver(read(prior/(k+'.world.json')),cue,slice(None))
    for row in proof['frames']:
        t = row['tick']
        controls = np.degrees([p['frames'][t]['radians'],u['frames'][t]['forearmRadians'],
                               u['frames'][t]['upperRadians']])
        e,b,f = sweep(third,t,*controls)
        estimate,err = surface(s,t-s.section.start,f[0])
        need(estimate==row['measured'] and err<.005 and length(e[0]-m.b[t])<.002,
             ('baseline mismatch',t,estimate,row['measured']))
    return m,third,clav,s,p,u,proof


def run(root,prior,host,latest,twists,poles,cover,wrist,k,out,compact=False):
    m,third,clav,s,p,u,proof = verify(root,prior,host,latest,twists,poles,cover,wrist,k)
    baseline = pack(m,clav)
    def peaks(x):
        return {name:float(abs(v).max()) for name,v in x.items()}
    limit = peaks(baseline)
    poses = np.degrees([[x['radians'],y['forearmRadians'],y['upperRadians']]
                        for x,y in zip(p['frames'],u['frames'],strict=True)])
    evidence = {row['tick']:row for row in proof['frames']}
    chosen = {}
    sample_cache = {}
    def move(model,t,angles):
        e,b,f = sweep(third,t,*angles)
        return one_frame(model,e[0],b[0],f[0],t)
    def predicted(t,target):
        key = (t,float(target[0]),float(target[1]))
        if key not in sample_cache:
            q = sweep(third,t,*target)[2][0]
            contacts,err = surface(s,t-s.section.start,q)
            need(err<.005,'adjacent triangle has no valid skin response')
            sample_cache[key] = contacts
        return sample_cache[key]
    def survives(t,target,desired):
        for a in [-.05,.05]:
            for b in [-.05,.05]:
                if predicted(t,target+[a,b,0])!=desired:
                    return False
        return True
    def acceptable(x):
        return all(abs(v).max()<=limit[name]+.0005 for name,v in x.items())
    proposed = m
    records = []
    for t,item in evidence.items():
        if not item['newOverThird']:
            continue
        before = item['measured']
        angles = poses[t]
        # Compare a useful failure case, removing the old rotational offset
        # at this one frame. Its neighbours are deliberately left in place.
        priorPose = np.zeros(3)
        reset = move(m,t,priorPose)
        record = dict(tick=t,originalAngles=angles.tolist(),third=item['prior'],before=before,
                      reset=dict(seam=predicted(t,priorPose),peaks=peaks(pack(reset,clav))))
        records.append(record)
        options = []
        increments = [.125,.25,.375] if compact else []
        for shift in [0.,*increments,.5,1.,1.5,2.,3.,3.5,4.,6.,8.]:
            for sign in ([-1,1] if shift else [1]):
                pole = sign*shift
                candidate = move(m,t,angles+[pole,0,0])
                mm = float(length(candidate.b[t]-m.b[t]))
                bend = float(angle(candidate.c[t]-candidate.b[t],candidate.finger[t]))
                difference = bend-baseline['bend'][t]
                if mm>(3. if compact else 6.) or difference>.10:
                    continue
                for delta in (0.,-.25,.25,-.5,.5,-1.,1.,-1.5,1.5,-1.625,1.625):
                    target = angles+[pole,delta,0]
                    if abs(target[1])>5:
                        continue
                    q = predicted(t,target)
                    remaining = added(q,item['prior'])
                    if added(q,before) or remaining>=item['newOverThird']:
                        continue
                    score = (remaining,difference>0. and not compact,mm+.3*abs(delta),float(abs(delta)))
                    options.append((score,target,q))
        options.sort(key=lambda x:x[0])
        record['improvingOptions'] = len(options)
        record['previousFrame'] = False
        record['testedMotion'] = 0
        found = False
        # First try a single frame without any bend increase. If this fails,
        # jointly test the preceding frame with a declared 0.1 degree budget.
        for coupled in (False,True):
            if found:
                break
            for _,target,q in options:
                if not survives(t,target,q):
                    continue
                candidate = move(proposed,t,target)
                measured = pack(candidate,clav)
                if not coupled:
                    record['testedMotion']+=1
                    if acceptable(measured) and (compact or measured['bend'][t]<=baseline['bend'][t]+.0005):
                        chosen[t] = target
                        proposed = candidate
                        found = True
                        break
                    continue
                j = t-1
                if j not in evidence or j in chosen or poses[j,0]==0:
                    continue
                for neighbour in [0.,-.5,.5,-1.,1.,-1.5,1.5,-2.,2.]:
                    previous = move(m,j,poses[j]+[neighbour,0,0])
                    if length(previous.b[j]-m.b[j])>(3. if compact else 6.) or angle(previous.c[j]-previous.b[j],
                                previous.finger[j])>baseline['bend'][j]+.10:
                        continue
                    for roll in [0.,-.25,.25,-.5,.5,-.75,.75,-1.,1.]:
                        prev = poses[j]+[neighbour,roll,0]
                        if abs(prev[1])>5:
                            continue
                        sample = predicted(j,prev)
                        if added(sample,evidence[j]['measured']) or not survives(j,prev,sample):
                            continue
                        for a in (0.,.5,-.5,1.,-1.):
                            if found:
                                break
                            earlier = move(proposed,j,prev+[0,0,a])
                            for b in (0.,.5,-.5,1.,-1.):
                                edited = move(earlier,t,target+[0,0,b])
                                record['testedMotion']+=1
                                if acceptable(pack(edited,clav)):
                                    chosen[j] = prev+[0,0,a]
                                    chosen[t] = target+[0,0,b]
                                    record['previousFrame'] = True
                                    proposed = edited
                                    found = True
                                    break
                        if found:
                            break
                    if found:
                        break
                if found:
                    break
    result = pack(proposed,clav)
    need(acceptable(result),'new motion peak')
    need(np.max(abs(result['fold']-baseline['fold']))<.001,'fold drift')
    detail = []
    for t,v in sorted(chosen.items()):
        detail.append(dict(tick=t,fromDegrees=poses[t].tolist(),toDegrees=v.tolist(),
            elbowDeltaMm=float(length(m.b[t]-proposed.b[t])),third=evidence[t]['prior'],
            measured=evidence[t]['measured'],estimate=predicted(t,v),
            bendChange=float(result['bend'][t]-baseline['bend'][t])))
    save(out/(k+'.preview.json'),dict(schema='offline/arm-seam-test@1',source=proof['receipt'],compact=compact,
        order=['pole','forearmRoll','upperRoll'],changes=detail,search=records,
        beforePeak=limit,afterPeak=peaks(result),
        before={key:v.tolist() for key,v in baseline.items()},
        after={key:v.tolist() for key,v in result.items()}))
    print(k,detail,[(r['tick'],r['testedMotion']) for r in records],flush=True)


if __name__=='__main__':
    args = [Path(v).resolve(strict=True) for v in sys.argv[1:] if v!='--compact']
    out = Path(tempfile.mkdtemp(prefix='join-',dir=args[0]/'arcbound'))
    print(out,flush=True)
    for k in '01':
        run(*args,k,out,'--compact' in sys.argv[1:])
