"""Reverse seek, rigid relocation, mirrored replay and source rejection trials."""
from copy import copy,deepcopy
import hashlib
from check import (Path,sys,sha,need,read,save,inputs,archive,GLB,Skin,triangles,np,
                   Rotation,bind,decode,apply,Surface,Finger)

def invalid(f):
    try:f()
    except ValueError:return
    raise AssertionError('invalid input was accepted')

def change_basis(sk,x,b,delta,world,basis,offset):
    def transform(q,left):return Rotation.from_matrix(left@q.as_matrix()@basis.T)
    converted=copy(sk)
    converted.parts={j:(ids,w,local@basis.T)for j,(ids,w,local) in sk.parts.items()}
    converted.rest={j:transform(q,basis)for j,q in sk.rest.items()}
    points=x@world.T+offset
    pose=[[(world@p+offset,transform(q,world),transform(l,basis))for p,q,l in ch]for ch in b]
    changes={d:[transform(q,basis)for q in qs]for d,qs in delta.items()}
    moved,_=converted.forward(points,pose,changes)
    return converted,pose,points,moved

def replay(job,out,k):
    asset,states,actor,slot,cue,report,labels=inputs(job,k)
    target=out/(k+'.target.json')
    plan=read(target)
    check=read(out/(k+'.check.json'))
    need(check['target']==sha(target),'target mismatch')
    bind(plan,job,k,cue,report)
    invalid(lambda:bind(dict(plan,copy='0'*64),job,k,cue,report))
    invalid(lambda:bind(dict(plan,actor=''),job,k,cue,report))
    invalid(lambda:bind(dict(plan,source={**plan['source'],'states.json':'0'*64}),job,k,cue,report))
    saved={}
    ticks=check['changes']
    for t,frame in archive(job,k,states,report):
        if t not in ticks:
            need(not plan['frames'][t]['joints'] and frame.sha==check['rows'][t]['geometry'],'changed outside range')
            continue
        if not saved:sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
        saved[t]=frame
    errors=[]
    for t in reversed(ticks):
        frame=saved[t]
        hand=triangles(frame,slot)
        x,b=sk.pose(actor(t),hand)
        item=plan['frames'][t]
        delta=decode(t,item,b)
        changed=deepcopy(item)
        changed['joints'][0]['before']=dict(x=0.,y=0.,z=0.,w=1.)
        invalid(lambda:decode(t,changed,b))
        invalid(lambda:decode(t+1,item,b))
        invalid(lambda:decode(t,dict(item,joints=item['joints'][:-1]),b))
        y,_=sk.forward(x,b,delta)
        apply(frame,slot,y[sk.indices])
        need(hashlib.sha256(frame.raw).hexdigest()==check['rows'][t]['geometry'],'reverse mismatch')
        apply(frame,slot,hand)
        need(hashlib.sha256(frame.raw).hexdigest()==frame.sha,'undo mismatch')
        for mirror in [True,False]:
            basis=np.diag([-1. if mirror else 1.,1.,1.])
            world=Rotation.from_euler('yxz',[137.,-17.,23.],degrees=True).as_matrix()@basis
            offset=np.array([2.8,.31,-4.9])
            sk2,b2,x2,y2=change_basis(sk,x,b,delta,world,basis,offset)
            mm=1000*np.linalg.norm(y2-(y@world.T+offset),axis=1)
            need(mm.max()<1e-8,'world reflection mismatch')
            record=dict(tick=t,mirror=mirror,maxMm=float(mm.max()))
            if t in plan['active']:
                surface=Surface(triangles(frame,4)@world.T+offset)
                orig=check['rows'][t]['fingers']
                ds=[]
                for d in [0,1]:
                    finger=Finger(sk2,x2,b2,labels,d)
                    got=surface.measure(y2[sk2.indices[finger.patch]])['mm']
                    ds.append(abs(got-orig[d]['after']['patch']))
                need(max(ds)<.001,'mirror pad mismatch')
                record['gapDifferenceMm']=ds
            errors.append(record)
    result=dict(target=sha(target),checkedReverse=len(ticks),unchanged=len(states)-len(ticks),
        checks=errors,maxMirrorMm=max(r['maxMm']for r in errors),
        maxGapDifferenceMm=max(max(r.get('gapDifferenceMm',[0]))for r in errors))
    save(out/(k+'.replay.json'),result)
    print(k,{k:v for k,v in result.items() if k!='checks'},flush=True)

if __name__=='__main__':
    for k in '01':replay(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve(),k)
