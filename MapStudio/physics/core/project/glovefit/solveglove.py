"""Extend an accepted two-finger clip with three coordinated proximal joints."""
import sys,math,itertools,tempfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'fingercheck'))
from verify import (inputs,archive,GLB,Skin,triangles,Frame,read,save,sha,need,np,bind,decode,
                    apply,Surface,Finger,segment_lengths,intersections,gzip,quat,vec)
from skin import as_object,Rotation,FLIP
from solve import normal
from extract import pairs,narrow

def setup(root,k):
    base=root/'holdhost/play-uqau3gyg'
    prior=root/'fingerhost/host-ev_8nu2x'
    audited=root/'fingercheck/native-_qj67k5q'
    receipt=read(prior/'receipt.json')
    asset,states,actor,slot,cue,report,labels=inputs(base,k)
    for ext in ['target.json','states.json','mesh.gz','world.json','digits.bin','directorpack']:
        path=prior/(k+'.'+ext)
        need(sha(path)==receipt['files'][path.name],'prior capture mismatch')
    target=read(prior/(k+'.target.json'))
    bind(target,base,k,cue,report)
    world=read(audited/(k+'.worldcheck.json'))
    need(world['receipt']==sha(prior/'receipt.json') and world['measurement']==sha(audited/(k+'.native.json')),
         'unverified prior')
    return base,prior,asset,states,actor,slot,cue,report,labels,target

def nonadjacent(ref,i,j):
    return np.linalg.norm(ref[i][:,:,None]-ref[j][:,None,:],axis=3).min((1,2))>1e-6

def near(mesh,ref,ids,other,limit=.00008):
    for a,b in pairs(mesh[ids],mesh[other],limit):
        i,j=ids[a],other[b]
        ok=nonadjacent(ref,i,j)
        if ok.any() and narrow(mesh[i[ok]],mesh[j[ok]])[0].min()<=limit**2:return True
    return False

def angle(q):return float(np.degrees(q.magnitude()))

def axes(sk,b,d):
    pos,q,local=b[d][0]
    shaft=normal(q.inv().apply(b[d][1][0]-pos))
    flex=normal((sk.rest[sk.fingers[d][0]].inv()*local).as_rotvec())
    side=normal(np.cross(flex,shaft))
    # Positive spread moves away from the previous finger, in the metacarpal frame.
    sign=np.sign(q.apply(np.cross(side,shaft))@(b[d][1][0]-b[d-1][1][0]))
    need(sign!=0,'unresolved spread')
    return side*sign,flex,shaft

def rotation(ax,key):
    result=Rotation.identity()
    for v,a in zip(ax,key):result=result*Rotation.from_rotvec(v*a,degrees=True)
    return result

def candidates(ax,limit):
    values=[]
    for spread in range(0,28):
        for curl in [0,-4,-8,-12,-14,-16,-20,4,8]:
            for roll in [0,-4,4]:
                key=(spread,curl,roll)
                q=rotation(ax,key)
                if angle(q)>limit:continue
                cost=angle(q)+.32*abs(roll)+.25*abs(curl)
                values.append((cost,key))
    return [key for _,key in sorted(values)]

def coordinated(sk,b,offsets,keys,alpha=1.):
    changes=dict(offsets)
    for d,key in enumerate(keys,2):
        delta=rotation(axes(sk,b,d),key)
        changes[d]=[Rotation.from_rotvec(delta.as_rotvec()*alpha),Rotation.identity(),Rotation.identity()]
    return changes

def trial(sk,x,b,offsets,keys,alpha=1.):
    return sk.forward(x,b,coordinated(sk,b,offsets,keys,alpha))[0][sk.indices]

def root_window(target,cue):
    ticks=[r['tick']for r in target['frames']if r['joints']]
    a,b=min(ticks),max(ticks)
    need(ticks==list(range(a,b+1)),'disjoint two-finger clip')
    ramp=min(a,cue['frame']-b,4)
    need(ramp>=2,'insufficient transition')
    return a,b,ramp

def choose(sk,data,labels,window,clearance=.08):
    a,b,ramp=window
    # Fit when the index flexes towards the middle finger. Confirm the whole interval.
    exposure=np.isin(np.arange(len(labels)),sk.exposed)
    by_digit=[np.flatnonzero((labels==n)&~exposure)for n in range(6)]
    def travel(t):
        x,ch,changes,ref=data[t]
        base,q,_=ch[1][0]
        p=ch[1][1][0]
        delta=q.apply(changes[1][0].apply(q.inv().apply(p-base)))+base-p
        return float(delta@normal(ch[2][1][0]-p))
    order=sorted(range(a,b+1),key=travel,reverse=True)
    keys,counts=[],[]
    for d in [2,3,4]:
        first=order[0]
        ax=axes(sk,data[first][1],d)
        for i,key in enumerate(candidates(ax,8.995*ramp),1):
            accepted=True
            for t in order:
                x,ch,changes,ref=data[t]
                h=trial(sk,x,ch,changes,keys+[key])
                if near(h,ref,by_digit[d],by_digit[d+1],clearance*.001):
                    accepted=False
                    break
            if accepted:
                keys.append(key)
                counts.append(i)
                break
        else:return None,counts
    return keys,counts

def weights(t,a,b,ramp):return min(1.,max(0.,1.-max(a-t,t-b,0)/ramp))

def predicted(data,sk,target,keys,window,states):
    for t,(x,b,changes,ref)in data.items():
        alpha=weights(t,*window)
        if alpha<=0:continue
        edits=coordinated(sk,b,changes,keys,alpha)
        recorded={j['id']:j['rotation']for j in states[t]['fingers']['joints']}
        row=target['frames'][t]
        for d in [2,3,4]:
            name=f'{d}.0'
            before=recorded[name]
            need(angle(quat(before).inv()*b[d][0][2])<.001,'pose mismatch')
            row['joints'].append(dict(id=name,before=before,delta=as_object(edits[d][0])))

def build(root,out,k):
    base,prior,asset,states,actor,slot,cue,report,labels,target=setup(root,k)
    window=root_window(target,cue)
    data={}
    for t,f in archive(base,k,states,report):
        if not weights(t,*window):continue
        if not data:sk=Skin(GLB(asset),actor(t),cue['giverHand'],f,slot)
        h=triangles(f,slot)
        x,b=sk.pose(actor(t),h)
        offsets=decode(t,target['frames'][t],b)
        data[t]=(x,b,offsets,h)
    for margin in [.08,.04,.02]:
        keys,counts=choose(sk,data,labels,window,margin)
        print(k,margin,keys,counts,flush=True)
        if keys:break
    need(keys,'no supported profile')
    predicted(data,sk,target,keys,window,states)
    path=out/(k+'.target.json')
    save(path,target)
    save(out/(k+'.plan.json'),dict(target=sha(path),source=sha(prior/path.name),keys=keys,
                                    tests=counts,thresholdMm=margin,window=window))

if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    out=Path(tempfile.mkdtemp(prefix='fit-',dir=root/'glovefit'))
    print(out,flush=True)
    for k in '01':build(root,out,k)
