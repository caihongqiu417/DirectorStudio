"""Offline elbow-plane polish in Unity world coordinates, xyz mm, xyzw quaternions."""
from pathlib import Path
import sys
import tempfile
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'farewell'))
from clearance_fit import (Giver, controls, check_source, native_source, read, save, sha, need,
                           length, unit, turn, angle, step)


def displacement(model, radians):
    """Positive means n cross (B - A), n points from shoulder A to hand C."""
    n = model.axis
    v = model.b-model.a
    radial = v-n*(n*v).sum(-1,keepdims=True)
    a = np.asarray(radians)[:,None]
    return (np.cos(a)-1)*radial+np.sin(a)*np.cross(n,radial)


def pose(model, radians):
    elbow = model.b+displacement(model,radians)
    u = turn(model.b-model.a,elbow-model.a)
    f = turn(model.c-model.b,model.c-elbow)
    return elbow, u*model.upper, f*model.lower


def theory(model):
    """Minimising bend aligns projected wrist-to-middle with the negative elbow pole."""
    side = np.cross(model.axis,model.pole)
    finger = unit(model.finger)
    theta = np.arctan2(-(finger*side).sum(-1),-(finger*model.pole).sum(-1))
    ideal = model.b+displacement(model,theta)
    return theta, angle(model.c-ideal,model.finger)


def velocity(q):
    return np.degrees((q[1:]*q[:-1].inv()).as_rotvec())


def measure(model, radians):
    b,upper,lower = pose(model,radians)
    relative = lower.inv()*model.wrist
    bend = angle(model.c-b,model.finger)
    return dict(bend=bend, elbowMm=length(b-model.b),
                upperEditDeg=np.degrees((upper*model.upper.inv()).magnitude()),
                forearmEditDeg=np.degrees((lower*model.lower.inv()).magnitude()),
                elbowStepMm=length(np.diff(b,axis=0)),
                elbowSecondMm=length(np.diff(b,axis=0,n=2)),
                bendStepDeg=np.abs(np.diff(bend)),
                upperStepDeg=step(upper),forearmStepDeg=step(lower),
                worldWristStepDeg=step(model.wrist),relativeStepDeg=step(relative),
                upperSecondDeg=length(np.diff(velocity(upper),axis=0)),
                forearmSecondDeg=length(np.diff(velocity(lower),axis=0)),
                relativeSecondDeg=length(np.diff(velocity(relative),axis=0)))


def peaks(values):
    return {k:dict(tick=int(v.argmax())+int('Step' in k or 'Second' in k),value=float(v.max()))
            for k,v in values.items()}


def solve(model, fps, cap=.50):
    """Do not trade an adjacent bend increase for a lower maximum."""
    n = len(model.a)
    zero = np.zeros(n)
    baseline = measure(model,zero)
    theta, floor = theory(model)
    scale = np.minimum(model.r,model.s)
    radius = ((model.b-model.a)*model.pole).sum(-1)
    burst = np.zeros(n,bool)
    burst[1:-1] = baseline['elbowSecondMm']>.24*scale[1:-1]
    burst[1:] |= np.maximum(baseline['relativeStepDeg'],baseline['forearmStepDeg'])>17.
    burst |= baseline['bend']>70.
    if not burst.any():
        return zero
    distance = np.min(abs(np.arange(n)[:,None]-np.flatnonzero(burst)),axis=1)
    margin = max(3,round(fps*.25))
    limit = 2*np.arcsin(np.clip(.5*cap*scale/radius,0.,1.))
    # In the half-circle toward the optimal pole the bend is non-increasing.
    allowed = np.minimum.reduce([limit,abs(theta)*1.75,np.full(n,np.radians(122.))])
    active = (distance<=margin)&(allowed>1e-5)&(radius>scale*.01)
    active[[0,-1]] = False
    if not active.any():
        return zero
    def full(x):
        a = zero.copy()
        a[active] = x*np.sign(theta[active])
        return a
    def terms(x):
        z = full(x)
        b,upper,lower = pose(model,z)
        bend = angle(model.c-b,model.finger)
        bias = (1+3*(distance/margin)**2)
        penalties = [((b-model.b)/scale[:,None])*bias[:,None]*1.4,
                     (bend-floor)*.11,np.diff(bend)*.07,
                     np.diff(b,axis=0)/12.,np.diff(b,axis=0,n=2)/8.,
                     np.square(length(np.diff(b,axis=0))/34.),
                     np.maximum(bend-70.,0.)*.07]
        for q in (upper,lower,lower.inv()*model.wrist):
            w = velocity(q)
            penalties.extend([w/8.,np.diff(w,axis=0)/6.,np.square(length(w)/10.)])
        return np.concatenate([x.ravel() for x in penalties])
    bounds = allowed[active]
    seed = np.minimum(bounds*.8,abs(theta[active])*.8)
    result = least_squares(terms,seed,bounds=(np.zeros_like(seed),bounds),
                           ftol=1e-6,gtol=1e-8,xtol=1e-8,max_nfev=140)
    need(result.success,'optimisation did not converge')
    result = full(result.x)
    result[abs(result)<1e-6] = 0.
    return result


def load(root,original,plan,host,k):
    doc,cue,rows,slots,old,_ = controls(root,k)
    source = check_source(original,k,old)
    package = native_source(host,k,source,plan/(k+'.target.json'),doc)
    receipt = check_source(host,k,package)
    def build(location):
        world = read(location/(k+'.world.json'))
        need(world['checkedReverse']==len(rows),'reverse')
        model = Giver(world,cue,slice(None))
        states = read(location/(k+'.states.json'))['states']
        measured = np.array([f['row']['hands'][slots[0]]['bend'] for f in states])
        need(abs(measured-angle(model.c-model.b,model.finger)).max()<.002,'bend mismatch')
        need(all(r['owner']==s['row']['owner'] and r['tick']==s['row']['tick']
                 for r,s in zip(rows,states,strict=True)),'transfer changed')
        return model
    return doc,cue,source,receipt,build(original),build(host)


def run(root,original,plan,host,k,out,cap):
    doc,cue,source,receipt,before,after = load(root,original,plan,host,k)
    radians = solve(after,doc['fps'],cap)
    z = np.zeros_like(radians)
    data = dict(original=measure(before,z), third=measure(after,z), preview=measure(after,radians))
    path = out/(k+'.pole.json')
    save(path,dict(copy=receipt['copy'],frames=[dict(tick=i,radians=float(v)) for i,v in enumerate(radians)]))
    b,u,f = pose(after,radians)
    _,floor = theory(after)
    save(out/(k+'.analysis.json'),dict(copy=receipt['copy'],target=sha(path),source=source,capture=receipt,
        actor=cue['giver'],side=cue['giverHand'],transfer=cue['frame'],cap=cap,floor=floor.tolist(),
        peak={key:peaks(metrics) for key,metrics in data.items()},
        series={key:{m:x.tolist() for m,x in metrics.items()} for key,metrics in data.items()},
        elbowMeters=(b*.001).tolist(),upperXYZW=u.as_quat().tolist(),forearmXYZW=f.as_quat().tolist()))
    print(k,peaks(data['preview']),flush=True)
    print('changed',np.flatnonzero(radians).tolist(),flush=True)
    print('frame, pole, bend, displacement, elbow velocity, upper, lower, relative')
    for i in np.flatnonzero(radians):
        p = data['preview']
        print(i,round(np.degrees(radians[i]),1),round(p['bend'][i],2),round(p['elbowMm'][i],1),
              *[round(p[k][i-1],2) for k in ('elbowStepMm','upperStepDeg','forearmStepDeg','relativeStepDeg')])


if __name__=='__main__':
    root,original,plan,host = [Path(p).resolve(strict=True) for p in sys.argv[1:5]]
    cap = float(sys.argv[5]) if len(sys.argv)>5 else .50
    need(0<cap<=.65,'invalid displacement budget')
    out = Path(tempfile.mkdtemp(prefix='pole-',dir=root/'armplane'))
    print(out,flush=True)
    for k in '01':
        run(root,original,plan,host,k,out,cap)
