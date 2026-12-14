"""Emit a separate, source-bound native joint preview. Never edit a take."""
from solve import (sys,Path,tempfile,collect,save,sha,need,np,quat,as_object,Mesh,gap,Rotation)
from coupled import Coupled

def smoothstep(u):
    return u*u*(3-2*u)

def trajectory(poses,active,guard=None,taper=False):
    solvers={t:Coupled(p,guard)for t,p in poses.items()}
    raw=np.stack([solvers[t].fit()for t in active])
    d=np.diff(np.eye(len(raw)),2,axis=0)
    guide=np.linalg.solve(np.eye(len(raw))+2.0*d.T@d,raw.reshape(len(raw),8)).reshape(raw.shape)
    # Bound a correction to the distal joint consistent with available easing time.
    guide[:,:,3]=np.clip(guide[:,:,3],-16,16)
    solved={t:solvers[t].fit(v)for t,v in zip(active,guide)}
    a,b=min(active),max(active)
    for t in poses:
        if t<a:
            u=(t-min(poses)+1)/(a-min(poses)+1)
            target=solved[a]*smoothstep(u)
        elif t>b:
            u=(max(poses)-t+1)/(max(poses)-b+1)
            target=solved[b]*smoothstep(u)
        else:continue
        solved[t]=solvers[t].fit(target,False)
        if taper and guard is not None:
            # Remove lateral squeeze sooner than curl during the transition to neutral.
            sign=-solvers[t].cone[0,4]
            spread,curl=solved[t][1,:2]
            if sign*spread>guard*u*max(0,curl):
                solved[t][1,0]=sign*guard*u*max(0,curl)
    return solved,raw

def joints(p,z,state):
    items=[]
    recorded={j['id']:j['rotation']for j in state['fingers']['joints']}
    for d,dqs in p.change(z).items():
        for j,dq in enumerate(dqs):
            name=f'{d}.{j}'
            original=recorded[name]
            need((quat(original).inv()*p.chains[d][j][2]).magnitude()<1e-5,'wrong joint basis')
            items.append(dict(id=name,before=original,delta=as_object(dq)))
    return items

def cross(p,tri):
    # Distal surface of each target against all adjacent digits, excluding shared roots.
    a,b=p.fingers
    weights=p.sk.weights
    mid=np.isin(p.sk.ids,p.sk.fingers[2])
    middle=np.flatnonzero(np.min((weights*mid).sum(1)[p.sk.indices],axis=1)>.5)
    mesh=lambda ids:Mesh(tri[ids],['skin']*len(tri))
    return [gap(mesh(x),mesh(y),.000005)['pairs'] for x,y in
            [(a.distal,b.faces),(b.distal,np.setdiff1d(a.faces,a.distal)),(b.distal,middle)]]

def produce(job,k,out,ease=6,guard=None,taper=False):
    poses,states,report,cue=collect(job,k,ease)
    active=report['changed']
    need(min(poses)>0 and max(poses)<cue['frame'],'insufficient pre-handoff runway')
    z,raw=trajectory(poses,active,guard,taper)
    source={ext:sha(job/(k+'.'+ext))for ext in ['states.json','world.json','diff.bin','digits.bin']}
    plan=dict(schema='cine/finger-target@1',copy=report['copy'],actor=cue['giver'],side=cue['giverHand'],
              source=source,active=active,frames=[])
    rows=[]
    for t,s in enumerate(states):
        js=[]
        if t in poses:
            p=poses[t]
            js=joints(p,z[t],s)
            mesh=p.triangles(z[t])
            m=p.surface.measure(mesh)
            selfcross=cross(p,mesh)
            critical=t in active
            before=p.measure(np.zeros((2,4))) if critical else None
            after=p.measure(z[t]) if critical else None
            failed=None
            if critical:
                iz=np.stack([f.fit(p.surface)for f in p.fingers])
                failed=dict(z=iz.tolist(),after=p.measure(iz),selfPairs=cross(p,p.triangles(iz)))
            row=dict(tick=t,z=z[t].tolist(),skinMm=m['mm'],pairs=m['pairs'],selfPairs=selfcross,
                     baselineMm=p.error,before=before,after=after,independent=failed)
            rows.append(row)
            print(k,t,z[t].round(1).tolist(),round(m['mm'],3),m['pairs'],selfcross,
                  [round(o['patch'],2)for o in after]if critical else '',flush=True)
        plan['frames'].append(dict(tick=t,joints=js))
    save(out/(k+'.fit.json'),dict(rows=rows,raw=raw.tolist(),guard=guard,taper=taper))
    save(out/(k+'.target.json'),plan)

if __name__=='__main__':
    job=Path(sys.argv[1]).resolve()
    out=Path(tempfile.mkdtemp(prefix='fit-',dir=Path(sys.argv[2]).resolve()))
    print(out,flush=True)
    guard=float(sys.argv[3]) if len(sys.argv)>3 else None
    for k in '01':produce(job,k,out,guard=guard,taper='--taper' in sys.argv[4:])
