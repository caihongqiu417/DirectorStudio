"""Bound hidden threshold crossings on the segments between existing samples.

Linear vertex motion only. Intervals that remain ambiguous at the resolution
limit are retained, never interpreted as a pass.
"""
from extract import Path,sys,np,zstd,hashlib,Mesh,read_frame,load,save,need,gap,box_gap,tempfile

ENTER=.0015
LEAVE=.003
RESOLUTION=1/4096

def bounds(p):
    return p.min((0,1)),p.max((0,1))

def portion(x,y,r):
    return np.flatnonzero(np.all((x.max(1)>=y[0]-r)&(x.min(1)<=y[1]+r),axis=1))

def level(m):
    return m.get('mm',m.get('lowerMm'))*.001

def check(a,b,x,y,left,right):
    # A sphere around the two endpoint positions contains all interpolants.
    # Boxes of their convex hulls suffice for this coarse rejection.
    need(a.labels==x.labels and b.labels==y.labels,'topology')
    d=((x.bounds[0]+x.bounds[1]-a.bounds[0]-a.bounds[1])+
       (y.bounds[0]+y.bounds[1]-b.bounds[0]-b.bounds[1]))*.25
    land=[np.concatenate([u.tri,v.tri-d],axis=1) for u,v in [(a,x),(b,y)]]
    box1,box2=map(bounds,land)
    if box_gap(box1,box2)>LEAVE:
        return dict(status='outside',samples=0)
    ia,ib=portion(land[0],box2,LEAVE+1e-9),portion(land[1],box1,LEAVE+1e-9)
    if not len(ia) or not len(ib):return dict(status='outside',samples=0)
    a0,b0=a.tri[ia],b.tri[ib]
    da,db=x.tri[ia]-a0,y.tri[ib]-b0
    # A single translation shared by both meshes cancels. Every barycentric
    # point's residual velocity is bounded by a maximum over its vertices.
    speed=sum(float(np.linalg.norm(v-d,axis=2).max()) for v in (da,db))+1e-10
    memo={0.:left,1.:right}
    def sample(t):
        if t not in memo:
            m=gap(Mesh(a0+t*da,a.labels,ia),Mesh(b0+t*db,b.labels,ib),.007)
            memo[t]=m
        return memo[t]
    found=[]
    unresolved=[]
    # The two tests serve different purposes. When both endpoints are outside
    # the entry band, look for a missed approach. When both are inside the
    # exit band, look for a missed gap.
    def test(lo,hi,touch):
        l,r=sample(lo),sample(hi)
        dl,dr=level(l),level(r)
        if touch:
            if (dl+dr-speed*(hi-lo))*.5>ENTER+1e-9:return
        else:
            if (dl+dr+speed*(hi-lo))*.5<LEAVE-1e-9:return
        mid=(lo+hi)*.5
        m=sample(mid)
        if (touch and level(m)<=ENTER) or (not touch and level(m)>=LEAVE):
            found.append(dict(kind='near' if touch else 'apart',time=mid,measurement=m))
            return
        if hi-lo<=RESOLUTION:
            uncertainty=speed*(hi-lo)*.5+1e-9
            if (touch and level(m)-uncertainty<=ENTER) or (not touch and level(m)+uncertainty>=LEAVE):
                unresolved.append([lo,hi])
            return
        test(lo,mid,touch)
        if not found:test(mid,hi,touch)
    lo,hi=level(left),level(right)
    if min(lo,hi)>ENTER:test(0.,1.,True)
    if max(lo,hi)<LEAVE and not found:test(0.,1.,False)
    transitions=[]
    for name,target in [('entry',ENTER),('exit',LEAVE)]:
        if (lo<=target)==(hi<=target):continue
        low,high=0.,1.
        while high-low>RESOLUTION:
            mid=(low+high)/2
            if (level(sample(mid))<=target)==(lo<=target):low=mid
            else:high=mid
        transitions.append(dict(limit=name,start=low,end=high,down=hi<lo,
            beforeMm=level(sample(low))*1000,afterMm=level(sample(high))*1000,
            before=sample(low),after=sample(high)))
    answer=dict(status='witness' if found else 'unresolved' if unresolved else 'thresholds',
        samples=len(memo)-2,velocityLimitMm=speed*1000)
    if unresolved:answer['unresolved']=unresolved
    if found:answer['witness']=found[0]
    if transitions:answer['transitions']=transitions
    return answer

def scan(root,data):
    archive=root/data['source']
    need(archive.resolve().is_relative_to(root/'retreat') and archive.suffix=='.zst','unsupported archive')
    result=[]
    hasher=hashlib.sha256()
    with zstd.open(archive,'rb') as f:
        prev=None
        for t,row in enumerate(data['rows']):
            meshes,identifier=read_frame(f,t,hasher)
            need(identifier==row['geometry'],'geometry mismatch')
            if prev is not None:
                checks={}
                for key in ('giver','receiver','hands'):
                    a,b=data['rolePairs'][key]
                    before=data['rows'][t-1]['distances'][key]
                    after=row['distances'][key]
                    checks[key]=check(prev[a],prev[b],meshes[a],meshes[b],before,after)
                result.append(dict(tick=t-1,checks=checks))
                if any(c['status'] in ['witness','unresolved'] for c in checks.values()):
                    print(t-1,[(k,r['status'],r['samples'])for k,r in checks.items()],flush=True)
            prev=meshes
    need(hasher.hexdigest()==data['vertices'],'wrong stream')
    return dict(copy=data['copy'],vertices=data['vertices'],enterMm=ENTER*1000,leaveMm=LEAVE*1000,
                resolution=RESOLUTION,model='linear',rows=result)

if __name__=='__main__':
    raw=Path(sys.argv[1]).resolve()
    root=raw.parents[1]
    dest=Path(tempfile.mkdtemp(prefix='intervals-',dir=raw.parent))
    print(dest,flush=True)
    for k in '01':
        d=scan(root,load(raw/(k+'.retreat.json')))
        save(dest/(k+'.json'),d)
        print(k,'samples',sum(c['samples'] for r in d['rows'] for c in r['checks'].values()),flush=True)
