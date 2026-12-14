"""Validate a serialized native local preview and scan final triangle streams."""
import struct,subprocess,json,hashlib,itertools,tempfile
from solve import (sys,Path,archive,inputs,GLB,Skin,Rotation,np,triangles,read,save,need,
                   sha,quat,Mesh,gap,Finger,Surface)
from measure import tool,DOTNET
from extract import pairs,narrow

def bind(plan,job,k,cue,report):
    need(plan['schema']=='cine/finger-target@1' and plan['copy']==report['copy'],'wrong pack')
    need(plan['actor']==cue['giver'] and plan['side']==cue['giverHand'],'wrong hand')
    need(len(plan['frames'])==report['frames'] and plan['active']==report['changed'],'timeline')
    for ext in ['states.json','world.json','diff.bin','digits.bin']:
        need(sha(job/(k+'.'+ext))==plan['source'][ext],('stale source',ext))

def decode(t,frame,b):
    need(t==frame['tick'],'wrong tick')
    out={}
    if not frame['joints']:return out
    need(len(frame['joints'])==6,'partial finger chain')
    for i,j in enumerate(frame['joints']):
        d,k=divmod(i,3)
        need(j['id']==f'{d}.{k}','wrong joint order')
        before,delta=j['before'],j['delta']
        for q in (before,delta):
            need(abs(sum(q[key]**2 for key in 'xyzw')-1)<1e-5,'bad quaternion')
        need((quat(before).inv()*b[d][k][2]).magnitude()<1e-5,'pose mismatch')
        out.setdefault(d,[]).append(quat(delta))
    return out

def apply(frame,slot,tri):
    i=0
    for name,n,off in frame.groups[slot][2]:
        dest=np.frombuffer(frame.raw,dtype='<f4',count=n*9,offset=off).reshape(n,3,3)
        dest[:]=tri[i:i+n]
        i+=n
    need(i==len(tri),'hand count')

def intersections(original,tri,i,j):
    # UV seams and adjacent faces sharing a bind-space vertex are not independent.
    result=[]
    if not len(i) or not len(j):return result
    for a,b in pairs(tri[i],tri[j],.000001):
        x,y=i[a],j[b]
        shared=np.linalg.norm(original[x][:,:,None]-original[y][:,None,:],axis=3).min((1,2))<1e-6
        x,y=x[~shared],y[~shared]
        if not len(x):continue
        ok=narrow(tri[x],tri[y])[1]
        result.extend(np.stack([x[ok],y[ok]],1).tolist())
    return result

def same_hand(sk,labels,original,tri):
    mask=np.isin(np.arange(len(labels)),sk.exposed)
    result={}
    for d,e in [(1,2),(1,3),(2,3),(1,4),(2,4),(1,5),(2,5)]:
        i,j=[np.flatnonzero(labels==id) for id in [d,e]]
        crossed=intersections(original,tri,i,j)
        skin=[pair for pair in crossed if np.all(mask[pair])]
        result[f'{d}-{e}']=dict(skin=skin,otherPairs=len(crossed)-len(skin))
    return result

def summary_self(record):
    return [sum(len(v['skin'])for v in record.values()),sum(v['otherPairs']for v in record.values())]

def scan(job,out,k,env):
    asset,states,actor,slot,cue,report,labels=inputs(job,k)
    target=out/(k+'.target.json')
    plan=read(target)
    bind(plan,job,k,cue,report)
    rows=[]
    changes=[]
    prev=[Rotation.identity()]*6
    previous=None
    cmd=[DOTNET/'dotnet.exe',out/'measure.dll',job/(k+'.states.json'),job/(k+'.digits.bin')]
    with subprocess.Popen(cmd,cwd=out,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        try:
            for t,frame in archive(job,k,states,report):
                if not t:sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
                original=triangles(frame,slot)
                x,b=sk.pose(actor(t),original)
                changeset=decode(t,plan['frames'][t],b)
                row=dict(tick=t,original=frame.sha)
                qs=[q for a in changeset.values()for q in a]or [Rotation.identity()]*6
                row['angle']=float(max(np.degrees(q.magnitude())for q in qs))
                row['step']=float(max(np.degrees((a.inv()*z).magnitude())for a,z in zip(prev,qs)))
                prev=qs
                if changeset:
                    changes.append(t)
                    y,_=sk.forward(x,b,changeset)
                    apply(frame,slot,y[sk.indices])
                    tri=triangles(frame,slot)
                    row['baselineMm']=sk.baseline(x,b)[1]
                    row['beforeSelf']=summary_self(same_hand(sk,labels,original,original))
                    row['self']=same_hand(sk,labels,original,tri)
                    row['afterSelf']=summary_self(row['self'])
                    if t in report['changed']:
                        surface=Surface(triangles(frame,4))
                        row['fingers']=[]
                        for d in [0,1]:
                            finger=Finger(sk,x,b,labels,d)
                            row['fingers'].append(dict(before=finger.measure(original,surface),
                                after=finger.measure(tri,surface),patchSize=len(finger.patch)))
                else:tri=original
                if previous is not None and (changeset or plan['frames'][t-1]['joints']):
                    row['quarterSkinPairs']=[]
                    row['quarterOtherPairs']=[]
                    for a in [.25,.5,.75]:
                        sample=(1-a)*previous+a*tri
                        skin,other=summary_self(same_hand(sk,labels,original,sample))
                        row['quarterSkinPairs'].append(skin)
                        row['quarterOtherPairs'].append(other)
                previous=tri
                row['geometry']=hashlib.sha256(frame.raw).hexdigest()
                proc.stdin.write(struct.pack('<i',len(frame.raw)))
                proc.stdin.write(frame.raw)
                proc.stdin.flush()
                data=json.loads(proc.stdout.readline())
                need(data['tick']==t and len(data['closest'])==10,'coverage')
                row.update(closest=data['closest'],main=data['hands'][slot],flags=data['flags'],checks=data['checks'])
                rows.append(row)
                if data['flags'] or row.get('afterSelf',[0])[0] or any(row.get('quarterSkinPairs',[])):
                    print(k,t,'flags',len(data['flags']),row.get('afterSelf'),row.get('quarterSkinPairs'),flush=True)
            proc.stdin.close()
            need(proc.wait()==0,'failed audit')
        except BaseException:
            proc.kill()
            raise
    result=dict(target=sha(target),copy=plan['copy'],source=plan['source'],changes=changes,
        peakAngle=max(r['angle']for r in rows),peakStep=max(r['step']for r in rows),
        minMm=min(d['mm']for r in rows for d in r['closest']),
        flagged=sum(len(r['flags'])for r in rows),rows=rows)
    print(k,{key:v for key,v in result.items()if key not in ['rows','source']},flush=True)
    save(out/(k+'.check.json'),result)
    return result

if __name__=='__main__':
    job,out=[Path(p).resolve(strict=True)for p in sys.argv[1:]]
    env=tool(out)
    for k in '01':scan(job,out,k,env)
