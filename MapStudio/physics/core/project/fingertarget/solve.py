"""Local post-grip rotations fitted to a segmented surface capture."""
import sys, tempfile
from scipy.spatial import cKDTree
from scipy.optimize import minimize
from skin import (GLB, Skin, Frame, Path, HERE, Rotation, NAMES, np, zstd, inputs, read, sha,
                  as_object, triangles, quat, need)
from measure import save
sys.path.insert(0,str(HERE.parent/'releaseaudit'))
from extract import Mesh,gap

def archive(job,k,states,report):
    base=job.parents[1]/'retreat'
    source,=[p for p in read(base/'world-1opy8km6/verified.json') if p['label']==k]
    need(source['copy']==report['copy'] and len(states)==report['frames'],'wrong base')
    path=base/source['mesh']/(k+'.bin.zst')
    need(path.resolve().is_relative_to(base),'source path')
    with zstd.open(path,'rb') as full,(job/(k+'.diff.bin')).open('rb') as diff:
        for t,state in enumerate(states):
            frame=Frame(full,t)
            if t in report['changed']:frame=Frame(diff,t)
            need(frame.sha==state['geometry'] and state['row']['tick']==t,('geometry',t))
            yield t,frame
        need(not full.read(1) and not diff.read(1),'extra frames')

def normal(v):
    n=np.linalg.norm(v,axis=-1,keepdims=True)
    need(np.min(n)>1e-8,'ambiguous axis')
    return v/n

class Surface:
    # A fine point net proposes updates only. Final measurements use triangles.
    def __init__(self,tri):
        self.tri=tri
        self.mesh=Mesh(tri,['prop']*len(tri))
        longest=np.linalg.norm(tri-np.roll(tri,1,axis=1),axis=2).max(1)
        count=np.maximum(1,np.ceil(longest/.0012).astype(int))
        need(int(np.sum(count**2))<4_000_000,'surface too large')
        batches=[]
        for n in np.unique(count):
            u,v=np.triu_indices(n+1)
            bary=np.column_stack((u,v-u,n-v))/n
            batches.append((bary@tri[count==n]).reshape(-1,3))
        self.tree=cKDTree(np.vstack(batches))
    def measure(self,tri):
        result=gap(Mesh(tri,['skin']*len(tri)),self.mesh,.15)
        need('mm'in result,'surface out of range')
        return result

class Finger:
    def __init__(self,sk,x,chains,labels,d):
        self.sk,self.x,self.chains,self.d=sk,x,chains,d
        bones=sk.fingers[d]
        ch=chains[d]
        flex=np.array([(sk.rest[id].inv()*j[2]).as_rotvec(degrees=True) for id,j in zip(bones,ch)])
        self.axes=normal(flex)
        self.spread=normal(np.cross(self.axes[0],ch[0][1].inv().apply(ch[1][0]-ch[0][0])))
        self.angle=np.r_[0.,np.linalg.norm(flex,axis=1)]
        self.lo=np.array([-40 if d==0 else -18,-28,-12,-12])-self.angle
        self.hi=np.array([40 if d==0 else 18,92,105,105])-self.angle
        self.faces=np.flatnonzero(labels==d+1)
        weight=(sk.weights*(sk.ids==bones[-1])).sum(1)
        self.distal=self.faces[np.all(weight[sk.indices[self.faces]]>=.5,axis=1)]
        q=ch[2][1].inv()
        local=q.apply(x-ch[2][0])
        shaft=normal(local[weight>.85].mean(0))
        toward=normal(np.cross(self.axes[-1],shaft))
        # Candidate volar patch. Require distal ownership and forward/flex-side centroids.
        pos=local[sk.indices[self.distal]].mean(1)
        self.patch=self.distal[(pos@shaft>.34*np.max(pos@shaft))&(pos@toward>0)]
        need(len(self.patch)>5,'no volar patch')
        self.mobile=np.unique(np.concatenate([sk.parts[j][0] for j in bones]))
        self.tip=np.isin(self.mobile,sk.indices[self.patch])
        self.anchors=np.unique(sk.indices[self.patch])

    def offsets(self,z):
        tilt=Rotation.from_rotvec(self.spread*z[0],degrees=True)
        flex=list(Rotation.from_rotvec(self.axes*z[1:,None],degrees=True))
        flex[0]=tilt*flex[0]
        return flex

    def points(self,z):
        y,_=self.sk.forward(self.x,self.chains,{self.d:self.offsets(z)})
        return y[self.mobile]

    def fit(self,surface,guide=None,iterations=14):
        # Linearize nearest surface constraints at each step. Jacobian in mm/degree.
        z=np.clip(np.zeros(4),self.lo,self.hi)
        target=1.10
        weights=np.array([1.35,1.,1.,1.3])
        rest=np.zeros(4) if guide is None else guide
        for it in range(iterations):
            y=self.points(z)
            dist,near=surface.tree.query(y,workers=1)
            n=(y-surface.tree.data[near])/np.maximum(dist[:,None],1e-15)
            dist=dist*1000
            i=np.argmin(np.where(self.tip,dist,np.inf))
            j=np.column_stack([np.sum(n*(self.points(z+step)-y),axis=1)*1e5 for step in np.eye(4)*.01])
            hold=dist<12
            h=j[hold]
            bound=.98-dist[hold]
            # Only the closest volar point is attracted. Every other sampled point is a barrier.
            a=j[i]
            r=dist[i]-target
            reg=.0015 if guide is None else .018
            mat=np.outer(a,a)+np.diag(reg*weights)
            linear=a*r+reg*weights*(z-rest)
            constraints=[] if not len(h) else [dict(type='ineq',fun=lambda v:h@v-bound,jac=lambda v:h)]
            cap=3.5 if it<8 else 1.
            opt=minimize(lambda v:v@(mat@v+2*linear),np.zeros(4),method='SLSQP',
                         jac=lambda v:2*(mat@v+linear),constraints=constraints,
                         bounds=list(zip(np.maximum(-cap,self.lo-z),np.minimum(cap,self.hi-z))),
                         options=dict(ftol=1e-8,maxiter=40))
            if not opt.success:break
            z+=opt.x
            if np.max(abs(opt.x))<.012:break
        return z

    def measure(self,tri,surface):
        out={}
        for tag,idx in [('all',self.faces),('distal',self.distal),('patch',self.patch)]:
            m=surface.measure(tri[idx])
            out[tag]=round(m['mm'],6)
            out[tag+'Pairs']=m['pairs']
            out[tag+'Faces']=[int(idx[m['witness'][0]['index']]),m['witness'][1]['index']]
        return out

class Pose:
    def __init__(self,sk,actor,labels,hand,prop):
        self.sk=sk
        self.x,self.chains=sk.pose(actor,hand)
        self.count,self.error,_=sk.baseline(self.x,self.chains)
        need(self.error<.002,('unmatched skin',self.error))
        self.fingers=[Finger(sk,self.x,self.chains,labels,d) for d in [0,1]]
        self.surface=Surface(prop)
    def change(self,z):
        return {d:f.offsets(z[d]) for d,f in enumerate(self.fingers)}
    def triangles(self,z):
        y,_=self.sk.forward(self.x,self.chains,self.change(z))
        return y[self.sk.indices]
    def measure(self,z):
        tri=self.triangles(z)
        return [f.measure(tri,self.surface) for f in self.fingers]

def collect(job,k,padding):
    asset,states,actor,slot,cue,report,labels=inputs(job,k)
    active=report['changed']
    need(active==list(range(min(active),max(active)+1)),'expected contiguous correction interval')
    poses={}
    for t,frame in archive(job,k,states,report):
        if not min(active)-padding<=t<=max(active)+padding:continue
        if not poses:sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
        poses[t]=Pose(sk,actor(t),labels,triangles(frame,slot),triangles(frame,4))
    return poses,states,report,cue

if __name__=='__main__':
    job=Path(sys.argv[1]).resolve()
    for k in '01':
        poses,states,report,cue=collect(job,k,0)
        for t,p in poses.items():
            z=np.array([f.fit(p.surface)for f in p.fingers])
            print(k,t,z.round(2).tolist(),[[m[x]for x in ['all','distal','patch','allPairs']]for m in p.measure(z)],flush=True)
