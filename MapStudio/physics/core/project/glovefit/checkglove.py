"""Compare a predicted or native coordinated hand with the actual two-digit capture."""
import hashlib,struct,subprocess,json
from contextlib import ExitStack
from solveglove import (sys,Path,setup,archive,GLB,Skin,triangles,Frame,read,save,sha,need,
    np,bind,apply,Finger,Surface,gzip,quat,angle,Rotation,nonadjacent,tempfile,root_window,vec)
from verify import tool,DOTNET,topology,compare_state,segment_lengths
from extract import pairs,narrow

def joint_changes(row,old,b,t,window):
    a,end,ramp=window
    need(row['tick']==t==old['tick'],'wrong tick')
    prefix=old['joints']
    keys=row['joints']
    need(keys[:len(prefix)]==prefix,'two-finger pose changed')
    tail=['2.0','3.0','4.0'] if a-ramp<t<end+ramp else []
    need([j['id']for j in keys[len(prefix):]]==tail,'incomplete neighbor pose')
    edits={}
    for key in keys:
        d,j=map(int,key['id'].split('.'))
        before=quat(key['before'])
        delta=quat(key['delta'])
        need(angle(before.inv()*b[d][j][2])<.001,'local pose mismatch')
        need(angle(delta)<90 and abs(sum(q*q for q in key['delta'].values())-1)<1e-5,'bad quaternion')
        edits.setdefault(d,[Rotation.identity()]*3)[j]=delta
    return edits

def local_error(before,after,keys):
    offsets={v['id']:quat(v['delta']) for v in keys}
    errors=[]
    for a,b in zip(before['fingers']['joints'],after['fingers']['joints'],strict=True):
        name=a['id']
        need(name==b['id'],'finger mapping')
        if name not in offsets:need(a==b,'non-keyed joint changed')
        expected=quat(a['rotation'])*offsets.get(name,Rotation.identity())
        errors.append(angle(expected.inv()*quat(b['rotation'])))
    need(len(errors)==15 and max(errors)<.001,'local rotations')
    return max(errors)

def indices(h,ref,labels,all_pairs=False):
    # Shared vertices and duplicated UV seams are excluded by their source position.
    # Keep the cross-material seam on a single digit separate from the inter-digit set.
    hits=[]
    for i,j in pairs(h,h,.000001):
        mask=i<j
        if not all_pairs:mask&=(labels[i]!=labels[j])&(labels[i]>0)&(labels[j]>0)
        i,j=i[mask],j[mask]
        if not len(i):continue
        keep=nonadjacent(ref,i,j)
        if keep.any():hits.append(np.column_stack((i[keep],j[keep])))
    if not hits:return np.empty((0,2),int)
    ij=np.vstack(hits)
    ok=narrow(h[ij[:,0]],h[ij[:,1]])[1]
    return ij[ok]

def describe(sk,labels,ref,h,full=False):
    ids=indices(h,ref,labels,full)
    a,b=ids.T
    x,y=np.minimum(labels[a],labels[b]),np.maximum(labels[a],labels[b])
    mask=(x!=y)&(x>0)
    inter=ids[mask]
    split=dict()
    for left in range(1,6):
        for right in range(left+1,6):
            split[f'{left}-{right}']=int(((x==left)&(y==right)).sum())
    summary=dict(pairs=len(inter),byDigit=split,examples=inter[:3].tolist(),
                 lineMm=segment_lengths(h,inter.tolist())[0])
    if full:
        exposed=np.isin(np.arange(len(labels)),sk.exposed)
        mixed=exposed[a]!=exposed[b]
        summary.update(palm=int(((x==0)&(y!=0)).sum()),
            sameDigitCuff=int(((x==y)&mixed).sum()),sameLabelSameMaterial=int(((x==y)&~mixed).sum()))
    return summary

def scan(root,fit,k,out,env,job=None):
    base,prior,asset,states,actor,slot,cue,report,labels,old=setup(root,k)
    target=fit/(k+'.target.json')
    plan=read(target)
    bind(plan,base,k,cue,report)
    meta=read(fit/(k+'.plan.json'))
    need(sha(target)==meta['target'] and sha(prior/target.name)==meta['source'],'plan hash')
    window=root_window(old,cue)
    a,end,ramp=window
    n=len(states)
    rows=[]
    previous=None
    last=[Rotation.identity()]*15
    if job is not None:
        source=job
        native=read(job/(k+'.states.json'))['states']
        need(len(native)==n and sha(job/target.name)==meta['target'],'wrong host plan')
        for ext in ['directorpack','digits.bin']:
            need(sha(job/(k+'.'+ext))==sha(base/(k+'.'+ext)),'native source')
        if (job/'receipt.json').exists():
            receipt=read(job/'receipt.json')
            for ext in ['mesh.gz','states.json','target.json','digits.bin','directorpack','world.json']:
                name=k+'.'+ext
                need(sha(job/name)==receipt['files'][name],'receipt mismatch')
    else:source=base
    cmd=[DOTNET/'dotnet.exe',out/'measure.dll',source/(k+'.states.json'),source/(k+'.digits.bin')]
    prior_results=read(root/'fingercheck/native-_qj67k5q'/(k+'.native.json'))
    with ExitStack()as context:
        current=context.enter_context(gzip.open(job/(k+'.mesh.gz'),'rb')) if job else None
        proc=context.enter_context(subprocess.Popen(cmd,cwd=out,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE))
        try:
            for t,frame in archive(base,k,states,report):
                ref=triangles(frame,slot)
                if t==0:sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
                x,b=sk.pose(actor(t),ref)
                item=plan['frames'][t]
                edits=joint_changes(item,old['frames'][t],b,t,window)
                allq=[q for d in range(5)for q in edits.get(d,[Rotation.identity()]*3)]
                row=dict(tick=t,base=frame.sha,peakStep=max(angle(q.inv()*u)for q,u in zip(last,allq)),
                         peakAngle=max(angle(q)for q in allq),extra=max(angle(q)for q in allq[6:]))
                last=allq
                if edits:
                    y,_=sk.forward(x,b,edits)
                    apply(frame,slot,y[sk.indices])
                predicted=triangles(frame,slot)
                if current:
                    actual=Frame(current,t)
                    need(actual.sha==native[t]['geometry'],'native geometry order')
                    topology(frame,actual,slot,bool(edits))
                    row['padChangeMm']=compare_state(states[t],native[t],slot)
                    row['localErrorDeg']=local_error(states[t],native[t],item['joints'])
                    frame=actual
                h=triangles(frame,slot)
                row['geometry']=hashlib.sha256(frame.raw).hexdigest()
                row['vertexErrorMm']=float(1000*np.linalg.norm(h-predicted,axis=2).max())
                if not edits:need(row['geometry']==row['base'],'changed outside key range')
                # Hand-to-prop and hand-to-hand sweeps use the measured topology, not finger labels.
                proc.stdin.write(struct.pack('<i',len(frame.raw)))
                proc.stdin.write(frame.raw)
                proc.stdin.flush()
                result=json.loads(proc.stdout.readline())
                need(result['tick']==t and len(result['closest'])==10,'sweep coverage')
                row.update(checks=result['checks'],flags=result['flags'],closest=result['closest'],hand=result['hands'][slot])
                if t in old['active']:
                    surface=Surface(triangles(frame,4))
                    row['fingers']=[]
                    for d in [0,1]:
                        finger=Finger(sk,x,b,labels,d)
                        prior_data=prior_results['rows'][t]['fingers'][d]['actual']
                        row['fingers'].append(dict(prior=prior_data,now=finger.measure(h,surface)))
                if a-ramp<=t<=end+ramp:
                    row['self']=describe(sk,labels,ref,h,True)
                    if t>a-ramp:
                        row['quarter']=[describe(sk,labels,ref,(1-u)*previous+u*h)for u in [.25,.5,.75]]
                    if t in old['active'] or (a<=t<=end and row['self']['pairs']):
                        print(k,t,'pairs',row['self']['pairs'],'palm',row['self']['palm'],
                            'patch',[d['now']['patch']for d in row.get('fingers',[])],flush=True)
                previous=h
                rows.append(row)
            proc.stdin.close()
            need(proc.wait()==0,'all pairs')
            if current:need(not current.read(1),'trailing bytes')
        except BaseException:
            proc.kill()
            raise
    samples=[v for r in rows[a:end+1]for v in [r['self']]+(r.get('quarter',[])if r['tick']>a else [])]
    result=dict(target=sha(target),source=meta['source'],copy=plan['copy'],native=bool(job),window=window,
                samples=len(samples),selfPeak=max(s['pairs']for s in samples),
                peakChangeDeg=max(r['peakStep']for r in rows),neighborAngle=max(r['extra']for r in rows),
                vertexMaxMm=max(r['vertexErrorMm']for r in rows),
                patchMaxChangeMm=max(abs(d['now']['patch']-d['prior']['patch']) for r in rows for d in r.get('fingers',[])),
                minimumMm=min(m['mm']for r in rows for m in r['closest']),flags=sum(len(r['flags'])for r in rows))
    if job:result.update(mesh=sha(job/(k+'.mesh.gz')),states=sha(job/(k+'.states.json')),
                         jointMaxDeg=max(r['localErrorDeg']for r in rows),padChangeMm=max(r['padChangeMm']for r in rows))
    save(out/(k+'.check.json'),dict(**result,rows=rows))
    print(k,result,flush=True)
    return result

def run(root,fit,job=None):
    out=Path(tempfile.mkdtemp(prefix='native-'if job else 'check-',dir=root/'glovefit'))
    print(out,flush=True)
    env=tool(out)
    records=[scan(root,fit,k,out,env,job)for k in '01']
    save(out/'summary.json',records)
    for result in records:
        need(result['selfPeak']==0 and result['flags']==0 and result['minimumMm']>0,'surface collisions')
        need(result['peakChangeDeg']<9 and result['vertexMaxMm']<.01 and result['patchMaxChangeMm']<.01,
             'unexpected angle or surface change')

if __name__=='__main__':run(*(Path(p).resolve(strict=True)for p in sys.argv[1:]))
