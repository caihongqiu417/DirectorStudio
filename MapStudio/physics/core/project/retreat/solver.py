"""Fit smooth native pose envelopes from measured central differences."""
from lab import *
import numpy as np
from scipy.spatial.transform import Rotation
from scipy.optimize import least_squares

def xyz(p):return np.array([p[k] for k in 'xyz'])
def rotations(rows,key):
    return Rotation.from_quat([[h[key][k] for k in 'xyzw'] for h in rows])
def angle(a,b):return np.rad2deg((a*b.inv()).magnitude())
def steps(r):return r[1:]*r[:-1].inv()
def norm(v):return np.linalg.norm(v,axis=-1)
def smooth(t):
    v=np.clip(t,0,1)
    return v*v*(3-2*v)
def weights(t,window):
    start,peak,end=window
    return smooth((t-start)/(peak-start))*smooth((end-t)/(end-peak))
def rows(scan,k):
    path=scan/(k+'.steps.jsonl')
    assert read(scan/'run.json')['inputs'][k]['steps']==sha(path)
    result={}
    for line in path.read_text('utf-8-sig').splitlines():
        state=json.loads(line)
        result.setdefault(state['tag'],[]).append(state)
    ref=result['raw']
    for group in result.values():
        for a,b in zip(group,ref,strict=True):
            assert a['arm']==b['arm']
            assert {k:v for k,v in a['row'].items() if k!='hands'}=={k:v for k,v in b['row'].items() if k!='hands'}
    return result

def window(cue):
    return np.arange(cue['frame'],cue['carryEnd'])
def matrix(rows,idx):
    return [s['row']['hands'][idx] for s in rows]
def actor(cue,row):
    return next(i for i,h in enumerate(row['hands']) if h['actor']==cue['receiver'] and h['hand']==cue['receiverHand'])
def basis(k):
    _,a,d=baseline(k)
    cue,=d['handoffs']
    t=window(cue)
    states=read(HANDLE/a['mesh']/(k+'.states.json'))['states']
    start=[states[i] for i in t]
    idx=actor(cue,start[0]['row'])
    original=[a['rows'][i]['before'][idx] for i in t]
    hand=matrix(start,idx)
    local=rotations(hand,'forearm').inv().apply(np.array([xyz(s['elbows'][idx])-xyz(h['wrist']) for s,h in zip(start,hand)]))
    return cue,t,idx,original,local
def response(hands,local):
    wrist=np.array([xyz(s['wrist']) for s in hands])
    elbow=wrist+rotations(hands,'forearm').apply(local)
    palm=np.array([xyz(s['palm']) for s in hands])
    return np.array([s['bend'] for s in hands]),[rotations(hands,v) for v in ['rotation','relative']],1000*np.hstack((wrist,elbow,palm))

def estimate(samples,k,stepSize=2):
    cue,t,idx,guide,local=basis(k)
    h=lambda res:response(matrix(res,idx),local)
    raw=samples['raw']
    assert [r['row']['tick'] for r in raw]==list(t)
    bend,Q,pos=h(raw)
    derivatives=[]
    for name in JOINTS:
        for j in range(3):
            neg=h(samples[name+str(j)+'-1'])
            plus=h(samples[name+str(j)+'1'])
            differential=np.column_stack((plus[0]-neg[0],
                *[(u*v.inv()).as_rotvec(degrees=True) for u,v in zip(plus[1],neg[1])],plus[2]-neg[2]))
            derivatives.append(differential/(2*stepSize))
    return cue,t,guide,bend,Q,pos,np.stack(derivatives,axis=2)

def envelopes(t,group):
    start,end=int(t[0]),int(t[-1])
    # Plane changes are strongest during the first half of the withdrawal.
    ratios=[[(0,.45,1)],[(0,.36,.82),(.18,.63,1)],
       [(0,.27,.63),(0,.45,.91),(.36,.73,1)],
       [(0,.36,.64),(.1,.45,.82),(.27,.55,.91),(.45,.73,1)]][group]
    return [tuple(start+round((end-start)*x) for x in arc) for arc in ratios]

def fit(model,group,margin,refine=False):
    cue,t,guide,bend,Q,pos,J=model
    windows=envelopes(t,group)
    W=np.stack([weights(t,curve) for curve in windows],axis=-1)
    D=(J[:,:,None,:]*W[:,None,:,None]).reshape(len(t),J.shape[1],-1)
    n=D.shape[2]
    # Native IK is nonlinear. Linearize each rotation *before* taking its
    # temporal difference, transporting the previous perturbation to this frame.
    initial=[]
    maps=[]
    limits=[]
    scales=[]
    strengths=[]
    def add(v,d,limit,scale,strength):
        initial.append(v)
        maps.append(d)
        limits.append(limit)
        scales.append(scale)
        strengths.append(np.broadcast_to(strength,np.shape(limit)))
    def values(key):return np.array([a[key] for a in guide])
    phase=(t-t[0])/(t[-1]-t[0])
    peak=int(np.argmax(values('relative')))
    central=(np.abs(np.arange(len(t))-peak)<=1) if refine else (phase>=.34)&(phase<=.56)
    target=values('bend')
    for p,(q,f) in enumerate(zip(Q,['world','relative'])):
        step=steps(q)
        velocity=step.as_rotvec(degrees=True)
        space=D[:,1+3*p:4+3*p]
        delta=space[1:]-step.as_matrix()@space[:-1]
        limit=values(f)[1:]-margin
        if refine:limit=np.where(phase[1:]<phase[peak-1],values(f)[1:]+2.,limit)
        add(velocity,delta,np.maximum(limit,1.5),1.,np.where(central[1:],2.5 if refine else 1.,.45))
    for j,field in enumerate(['wristStepMm','elbowStepMm']):
        x=7+j*3
        add(np.diff(pos[:,j*3:j*3+3],axis=0),np.diff(D[:,x:x+3],axis=0),
            values(field)[1:]+1.5,6,.18 if refine else .33)
    base=np.stack(initial)
    M=np.stack(maps)
    bounds=np.stack(limits)
    gains=np.stack(strengths)/np.array(scales)[:,None]
    tight=np.where(central,1.0,.05 if refine else .13)
    cap=target-np.where(central,margin,0)
    linear=np.vstack([np.eye(n)*(.045 if refine else .022),D[:,7:].reshape(-1,n)*.0017,
             np.diff(D[:,7:],axis=0).reshape(-1,n)*.004,D[:,1:7].reshape(-1,n)*.004])
    def compute(x,jac=False):
        motion=base+M@x
        length=norm(motion)
        diff=bend+D[:,0]@x-cap
        if jac:
            F=np.einsum('ijk,ijkn->ijn',motion/np.maximum(length[:,:,None],1e-7),M)
            return np.vstack([(F*((length>bounds)*gains)[:,:,None]).reshape(-1,n),
              D[:,0]*(tight*(diff>0))[:,None],linear])
        return np.hstack([(np.maximum(length-bounds,0)*gains).ravel(),np.maximum(diff,0)*tight,linear@x])
    limit=6 if refine else 16
    x=least_squares(compute,np.zeros(n),jac=lambda x:compute(x,True),bounds=(-limit,limit),max_nfev=50).x
    controls=[]
    for curve,block in zip(windows,x.reshape(len(windows),len(JOINTS),3)):
        offsets={joint:[round(float(v),3) for v in angles] for joint,angles in zip(JOINTS,block) if norm(angles)>.04}
        if offsets:controls.append(key(cue,*curve,offsets,'native'))
    return dict(tag=f'curves{group}_margin{margin}',ticks=t.tolist(),keys=[],other=controls)

def proposals(scan,k):
    groups=rows(scan,k)
    model=estimate(groups,k)
    return [dict(tag='raw',ticks=model[1].tolist(),keys=[],other=[])]+[
        fit(model,n,margin) for n in range(4) for margin in [.4,1.2,2.2]]

def scores(scan,k):
    cue,t,idx,guide,local=basis(k)
    results={}
    for tag,states in rows(scan,k).items():
        h=matrix(states,idx)
        b,Q,P=response(h,local)
        w,r=[np.r_[0.,np.degrees(steps(q).magnitude())] for q in Q]
        elbow=np.r_[0.,norm(np.diff(P[:,3:6],axis=0))]
        wrist=np.r_[0.,norm(np.diff(P[:,:3],axis=0))]
        results[tag]=[dict(tick=int(frame),bend=b[j],world=w[j],relative=r[j],elbow=elbow[j],wrist=wrist[j]) for j,frame in enumerate(t)]
        print(k,tag,*[round(v,2) for v in [b[b.shape[0]//3],b[np.argmax([s['relative'] for s in guide])],max(w),max(r),max(elbow)]])
    return results
if __name__=='__main__':
    scan=local(sys.argv[1])
    plans={k:proposals(scan,k) for k in REFERENCE}
    out=run(local(read(scan/'run.json')['engine']),plans,'trial')
    write(out/'scores.json',{k:scores(out,k) for k in plans})
