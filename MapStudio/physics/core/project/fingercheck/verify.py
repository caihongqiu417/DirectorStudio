"""Read actual post-Seek Unity frames. Never run the engine or modify a capture."""
from pathlib import Path
import sys,struct,json,gzip,tempfile,subprocess,hashlib
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'fingertarget'))
from check import (bind,decode,apply,inputs,archive,GLB,Skin,triangles,read,save,sha,need,
                   quat,np,Surface,Finger,tool,DOTNET,intersections)
from measure import Frame,vec,distance

def local_error(previous,current,changeset):
    a=previous['fingers']['joints']
    b=current['fingers']['joints']
    expected={f'{d}.{i}':q for d,qs in changeset.items() for i,q in enumerate(qs)}
    errors=[]
    need(len(a)==len(b)==15,'finger count')
    for old,new in zip(a,b):
        key=old['id']
        need(key==new['id'],'joint id')
        if key not in expected:need(old==new,'non-target digit changed')
        q=quat(old['rotation'])
        if key in expected:
            q=q*expected[key]
            need(new['raw']==old['raw'] or (old['raw']==old['rotation'] and new['raw']==new['rotation']),
                 'raw pose changed')
        errors.append(float(np.degrees((q.inv()*quat(new['rotation'])).magnitude())))
    return max(errors)

def compare_state(old,new,slot):
    # ReadPad.rendered may change if adjacent weights influence the calibrated surface.
    for field in ('row','arm','elbows','shoulders','give','take'):
        need(old[field]==new[field],('unexpected playback change',field,old['row']['tick']))
    need(len(new['pads'])==len(old['pads'])==4,'pad count')
    for i,(a,b) in enumerate(zip(old['pads'],new['pads'])):
        if i!=slot:need(a==b,'unrelated palm changed')
        else:
            for field in ('point','normal','calibrated','material'):need(a[field]==b[field],('palm',field))
    return distance(vec(old['pads'][slot]['rendered']),vec(new['pads'][slot]['rendered']))

def topology(old,new,slot,active):
    need(old.groups==new.groups,'topology changed')
    for i,(a,b,_) in enumerate(old.groups):
        if active and i==slot:continue
        need(memoryview(old.raw)[a:b]==memoryview(new.raw)[a:b],('untouched geometry changed',i))

def self_sets(sk,labels,reference,tri):
    skin=np.isin(np.arange(len(labels)),sk.exposed)
    exposed,rest=set(),set()
    for d,e in [(1,2),(1,3),(2,3),(1,4),(2,4),(1,5),(2,5)]:
        ix,iy=[np.flatnonzero(labels==digit) for digit in [d,e]]
        for a,b in intersections(reference,tri,ix,iy):
            (exposed if skin[a] and skin[b] else rest).add((a,b))
    return exposed,rest

def segment_lengths(mesh,pairs):
    """Sum noncoplanar intersection lengths per face pair, never a depth."""
    if not pairs:return 0.,0
    a,b=np.array(sorted(pairs),dtype=int).T
    x,y=mesh[a],mesh[b]
    hits=[]
    for lhs,rhs in [(x,y),(y,x)]:
        u=rhs[:,1]-rhs[:,0]
        v=rhs[:,2]-rhs[:,0]
        n=np.cross(u,v)
        dot=lambda a,b:np.sum(a*b,axis=1)
        nn=dot(n,n)
        for k in range(3):
            p=lhs[:,k]
            e=lhs[:,(k+1)%3]-p
            den=dot(e,n)
            valid=(abs(den)>1e-22)&(nn>1e-32)
            t=dot(rhs[:,0]-p,n)/np.where(valid,den,1)
            hit=p+t[:,None]*e
            d=hit-rhs[:,0]
            cu=dot(np.cross(d,v),n)
            cv=dot(np.cross(u,d),n)
            valid&=(t>=-1e-9)&(t<=1+1e-9)&(cu>=-1e-9*nn)&(cv>=-1e-9*nn)&(cu+cv<=nn*(1+1e-9))
            hits.append(np.where(valid[:,None],hit,np.nan))
    p=np.stack(hits,1)
    lengths=np.linalg.norm(p[:,:,None]-p[:,None,:],axis=3)
    longest=np.nan_to_num(lengths,nan=0).max((1,2))
    return float(1000*longest.sum()),int(np.sum(longest<1e-10))

def self_check(sk,labels,reference,old,new):
    result={}
    before=self_sets(sk,labels,reference,old)
    after=self_sets(sk,labels,reference,new)
    for name,a,b in zip(('skin','other'),before,after):
        original,unmeasured_a=segment_lengths(old,a)
        measured,unmeasured_b=segment_lengths(new,b)
        result[name]=dict(before=len(a),after=len(b),new=len(b-a),removed=len(a-b),
                          example=list(sorted(b-a)[:2]),beforeLineMm=original,afterLineMm=measured,
                          missingLength=[unmeasured_a,unmeasured_b])
    return result

def sample(job,k,pred,base,out,env):
    need(k.isascii()and k.isdigit(),'numeric clip')
    asset,states,actor,slot,cue,report,labels=inputs(base,k)
    target=pred/(k+'.target.json')
    plan=read(target)
    bind(plan,base,k,cue,report)
    estimation=read(pred/(k+'.check.json'))
    need(estimation['target']==sha(target),'forecast binding')
    for suffix,expected in [('directorpack',plan['copy']),('digits.bin',plan['source']['digits.bin']),
                            ('target.json',estimation['target'])]:
        need(sha(job/(k+'.'+suffix))==expected,('wrong file',suffix))
    native_file=job/(k+'.states.json')
    pose_sha=sha(native_file)
    measured=read(native_file)['states']
    need(len(states)==len(measured)==len(plan['frames'])==len(estimation['rows']),'time range')
    stream=job/(k+'.mesh.gz')
    cmd=[DOTNET/'dotnet.exe',out/'measure.dll',native_file,job/(k+'.digits.bin')]
    rows=[]
    issues=[]
    last=None
    def test(ok,kind,t):
        if not ok:
            issues.append([kind,t])
            print(k,kind,t,flush=True)
    with gzip.open(stream,'rb') as full,subprocess.Popen(cmd,cwd=out,env=env,stdin=subprocess.PIPE,
                                                        stdout=subprocess.PIPE) as proc:
        try:
            for t,base_frame in archive(base,k,states,report):
                native=Frame(full,t)
                current=measured[t]
                need(native.sha==current['geometry'],('wrong Player geometry',t))
                original=triangles(base_frame,slot)
                if t==0:sk=Skin(GLB(asset),actor(t),cue['giverHand'],base_frame,slot)
                x,b=sk.pose(actor(t),original)
                offsets=decode(t,plan['frames'][t],b)
                topology(base_frame,native,slot,bool(offsets))
                row=dict(tick=t,geometry=native.sha,original=base_frame.sha,
                         localErrorDegrees=local_error(states[t],current,offsets),
                         renderedPadShiftMm=compare_state(states[t],current,slot))
                test(row['localErrorDegrees']<.001,'joint rotation error',t)
                predicted=estimation['rows'][t]
                tri=triangles(native,slot)
                if offsets:
                    y,_=sk.forward(x,b,offsets)
                    apply(base_frame,slot,y[sk.indices])
                    error=1000*np.linalg.norm(tri-triangles(base_frame,slot),axis=2)
                    row['vertexMaxMm']=float(error.max())
                    row['vertexP95Mm']=float(np.percentile(error,95))
                    row['vertexMaxFace']=int(error.max(1).argmax())
                    test(row['vertexMaxMm']<.01,'skin prediction error',t)
                    row['self']=self_check(sk,labels,original,original,tri)
                    if t in plan['active']:
                        surface=Surface(triangles(native,4))
                        fingers=[]
                        for d in [0,1]:
                            mask=Finger(sk,x,b,labels,d)
                            actual=mask.measure(tri,surface)
                            entry=predicted['fingers'][d]
                            expected=entry['after']
                            worst=max(abs(expected[key]-actual[key])for key in ('all','distal','patch'))
                            fingers.append(dict(before=entry['before'],prediction=expected,actual=actual,errorMm=worst))
                            test(worst<.01 and 0<actual['patch']<entry['before']['patch'],'pad prediction error',t)
                        row['fingers']=fingers
                need(hashlib.sha256(base_frame.raw).hexdigest()==predicted['geometry'],'forecast mismatch')
                if last is not None and (offsets or plan['frames'][t-1]['joints']):
                    a,b0=last
                    row['between']=[self_check(sk,labels,original,(1-u)*a+u*original,(1-u)*b0+u*tri)
                                    for u in [.25,.5,.75]]
                last=(original,tri)
                for detail in ([row['self']]if offsets else [])+row.get('between',[]):
                    for name,v in detail.items():
                        test(v['after']<=v['before'],'same hand count increased '+name,t)
                    test(detail['skin']['after']==0,'adjacent finger collision',t)
                proc.stdin.write(struct.pack('<i',len(native.raw)))
                proc.stdin.write(native.raw)
                proc.stdin.flush()
                data=json.loads(proc.stdout.readline())
                need(data['tick']==t and len(data['closest'])==10,'missing pairs')
                test(not data['flags'],'collision or unresolved interval',t)
                test(min(p['mm']for p in data['closest'])>0,'zero distance',t)
                row.update(closest=data['closest'],main=data['hands'][slot],flags=data['flags'],checks=data['checks'])
                row['minimumErrorMm']=abs(row['main']['skinMm']-predicted['main']['skinMm'])
                test(row['minimumErrorMm']<.01,'whole hand distance mismatch',t)
                rows.append(row)
                if 'fingers'in row:
                    print(k,t,'max vertex mm',round(row['vertexMaxMm'],6),
                          'patch mm',[v['actual']['patch']for v in row['fingers']],
                          'other pairs',row['self']['other']['after'],flush=True)
            need(not full.read(1),'trailing mesh payload')
            proc.stdin.close()
            need(proc.wait()==0,'sweep subprocess')
        except BaseException:
            proc.kill()
            raise
    need(sha(native_file)==pose_sha,'capture changed during check')
    samples=[s for r in rows for s in ([r['self']] if 'self'in r else [])+r.get('between',[])]
    summary=dict(copy=plan['copy'],target=sha(target),states=pose_sha,mesh=sha(stream),
        vertexMaxMm=max(r.get('vertexMaxMm',0)for r in rows),
        localMaxDegrees=max(r['localErrorDegrees']for r in rows),
        patchMaxErrorMm=max(f['errorMm']for r in rows for f in r.get('fingers',[])),
        padShiftMm=max(r['renderedPadShiftMm']for r in rows),
        minimumMm=min(p['mm']for r in rows for p in r['closest']),
        flagged=sum(len(r['flags'])for r in rows),
        skinPeak=max(s['skin']['after'] for s in samples),otherPeak=max(s['other']['after']for s in samples),
        peakNewOtherPairs=max(s['other']['new']for s in samples),
        maxOtherLineMm=max(s['other']['afterLineMm']for s in samples),
        maxOtherLineIncreaseMm=max(s['other']['afterLineMm']-s['other']['beforeLineMm']for s in samples),
        sampledComparisons=len(samples),issues=issues)
    save(out/(k+'.native.json'),dict(**summary,rows=rows))
    print(k,summary,flush=True)
    return summary

def run(job,pred,base,area,keys):
    out=Path(tempfile.mkdtemp(prefix='native-',dir=area))
    print(out,flush=True)
    env=tool(out)
    results={k:sample(job,k,pred,base,out,env)for k in keys}
    save(out/'summary.json',results)
    need(all(not r['issues']for r in results.values()),'native mismatch or collision')
    return out

if __name__=='__main__':
    run(*(Path(arg).resolve(strict=True)for arg in sys.argv[1:5]),sys.argv[5:]or ['0','1'])
