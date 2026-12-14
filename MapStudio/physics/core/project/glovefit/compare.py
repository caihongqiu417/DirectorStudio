"""Compare bind pose, pre-grip, accepted two-digit capture and nine-joint capture."""
from solveglove import (sys,Path,setup,archive,GLB,Skin,triangles,Frame,read,save,sha,need,
    np,gzip,quat,angle,Rotation,vec,trial,root_window,FLIP)
from checkglove import describe,indices,joint_changes
from skin import NAMES
from replay import change_basis

def bind_triangles(glb,sk,actor,frame,slot):
    wrist=next(j['source']for j in actor['joints']if j['name']==sk.side+'Hand')
    parts=[]
    for m,(name,count,_)in enumerate(frame.groups[slot][2]):
        primitive,=glb.parts[int(name.split(' · ')[0])]
        xyz=glb.get(primitive[0]['attributes']['POSITION'])
        face,*_=glb.part(name,glb.ids[wrist])
        need(len(face)==count,'bind material mismatch')
        parts.append(xyz[face[:,sk.winding[m]]]*FLIP)
    return np.vstack(parts)

def witnesses(sk,glb,ref,labels):
    hits=indices(ref,ref,labels)
    result=[]
    for d in range(1,5):
        hit=hits[np.all(np.sort(labels[hits],axis=1)==(d,d+1),axis=1)]
        if not len(hit):continue
        reversed_order=labels[hit[:,0]]!=d
        hit[reversed_order]=hit[reversed_order,::-1]
        weights=[]
        for i in range(2):
            ix=sk.indices[hit[:,i]]
            weights.append({glb.nodes[b]['name']:float(w)for b in np.unique(sk.ids[ix])
                            if (w:=((sk.ids[ix]==b)*sk.weights[ix]).sum(2).mean())>.001})
        result.append(dict(pair=[d,d+1],count=len(hit),example=hit[0].tolist(),influences=weights))
    return result

def world_errors(sk,actor,observed,marks):
    old={j['name']:j for j in actor['joints']}
    now={j['name']:j for j in observed['joints']}
    touched=set()
    errors=[[0.,0.]]
    for d,chain in enumerate(sk.fingers):
        for i,bone in enumerate(chain):
            if bone not in marks:continue
            key=sk.side+NAMES[d]+str(i+1)
            touched.add(key)
            root,q=marks[bone]
            errors.append([float(np.linalg.norm(vec(now[key]['position'])-root)*1000),
                           angle(q.inv()*quat(now[key]['rotation']))])
    need(old.keys()==now.keys()and all(old[j]==now[j]for j in old.keys()-touched),'other joint changed')
    mm,deg=np.max(errors,axis=0)
    need(mm<.01 and deg<.001,'world remap error')
    return float(mm),float(deg)

def study(root,fit,job,out,k):
    base,prior,asset,states,actor,slot,cue,report,labels,old=setup(root,k)
    proof=read(out/(k+'.check.json'))
    meta=read(fit/(k+'.plan.json'))
    target=read(fit/(k+'.target.json'))
    need(meta['target']==proof['target']==sha(job/(k+'.target.json')) and proof['native'],'expected native')
    receipts=read(job/'receipt.json')
    need(receipts['source']==fit.name and receipts['files'][k+'.world.json']==sha(job/(k+'.world.json')),
         'world binding')
    world=read(job/(k+'.world.json'))
    oldworld=read(prior/(k+'.world.json'))
    n=len(states)
    need(world['checkedReverse']==oldworld['checkedReverse']==n,'native rewind')
    window=root_window(old,cue)
    a,b,r=window
    samples={}
    with gzip.open(prior/(k+'.mesh.gz'),'rb')as f,gzip.open(job/(k+'.mesh.gz'),'rb')as g:
        for t,base_frame in archive(base,k,states,report):
            earlier=Frame(f,t)
            current=Frame(g,t)
            need(current.sha==proof['rows'][t]['geometry'],'wrong geometry')
            if not (a-r<t<b+r):
                need(earlier.sha==current.sha and oldworld['frames'][t]==world['frames'][t],'outside clip')
                continue
            if not samples:
                glb=GLB(asset)
                sk=Skin(glb,actor(t),cue['giverHand'],base_frame,slot)
                bind=bind_triangles(glb,sk,actor(t),base_frame,slot)
                origin=dict(asset=sha(asset),bind=describe(sk,labels,bind,bind,True))
            samples[t]=(triangles(base_frame,slot),triangles(earlier,slot),triangles(current,slot))
    rows=[]
    for t,(ref,h0,h1)in reversed(list(samples.items())):
        x,ch=sk.pose(actor(t),ref)
        edits=joint_changes(target['frames'][t],old['frames'][t],ch,t,window)
        y,marks=sk.forward(x,ch,edits)
        old_pose=oldworld['frames'][t]
        new_pose=world['frames'][t]
        for u,v in zip(old_pose['actors'],new_pose['actors'],strict=True):
            if u['id']==cue['giver']:
                mm,deg=world_errors(sk,actor(t),v,marks)
            else:need(u==v,'different recipient')
        error=float(np.max(np.linalg.norm(y[sk.indices]-h1,axis=2))*1000)
        need(error<.01,'reverse sample')
        origin_error=0.
        for sign in [-1.,1.]:
            basis=np.diag([sign,1.,1.])
            transform=Rotation.from_euler('yxz',[-111.,17.,24.],degrees=True).as_matrix()@basis
            offset=np.array([2.2,-.3,5.1])
            _,_,_,projected=change_basis(sk,x,ch,edits,transform,basis,offset)
            origin_error=max(origin_error,float(1000*np.linalg.norm(projected-(y@transform.T+offset),axis=1).max()))
        need(origin_error<1e-7,'mirror placement error')
        row=dict(tick=t,worldMm=mm,worldDeg=deg,reverseMm=error,mirrorMm=origin_error,
                 previous=describe(sk,labels,ref,h0,True),now=proof['rows'][t]['self'])
        if t in old['active']:
            # Ablate the neighbor chain. The two approved digits are kept identical.
            limited={d:q for d,q in edits.items()if d<=2}
            alone=sk.forward(x,ch,limited)[0][sk.indices]
            row['middleOnly']=describe(sk,labels,ref,alone,True)
        if t==min(old['active']):
            raw=states[t]['fingers']['joints']
            pose={d:[ch[d][i][2].inv()*quat(raw[3*d+i]['raw'])for i in range(3)]for d in range(5)}
            h=sk.forward(x,ch,pose)[0][sk.indices]
            origin.update(tick=t,rawReconstructed=describe(sk,labels,ref,h,True),
                          hold=describe(sk,labels,ref,ref,True),controls=witnesses(sk,glb,ref,labels))
        rows.append(row)
    rows.reverse()
    summary=dict(source=sha(prior/'receipt.json'),capture=sha(job/'receipt.json'),
        measurement=sha(out/(k+'.check.json')),frames=n,unedited=n-len(rows),
        maxWorldMm=max(v['worldMm']for v in rows),maxWorldDeg=max(v['worldDeg']for v in rows),
        maxReverseMm=max(v['reverseMm']for v in rows),maxMirrorMm=max(v['mirrorMm']for v in rows))
    save(out/(k+'.origin.json'),dict(**summary,origin=origin,rows=rows))
    print(k,summary,flush=True)

if __name__=='__main__':
    for k in '01':study(*(Path(v).resolve(strict=True)for v in sys.argv[1:5]),k)
