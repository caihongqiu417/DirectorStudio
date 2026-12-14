"""Try a simultaneous two-digit fit, with explicit neighboring phalanx separation."""
from solve import np,normal,need,minimize,collect,Path,sys

class Coupled:
    def __init__(self,p,guard=None):
        self.p=p
        sk=p.sk
        self.lo=np.concatenate([f.lo for f in p.fingers])
        self.hi=np.concatenate([f.hi for f in p.fingers])
        self.cone=None
        if guard is not None:
            # Signed spread depends on the rig. Limit motion TOWARDS the middle
            # knuckle in proportion to flexion, to avoid squeezing a shared glove.
            ref=p.chains[1][1][0]
            velocity=p.chains[1][0][1].apply(np.cross(p.fingers[1].spread,
                         p.chains[1][0][1].inv().apply(ref-p.chains[1][0][0])))
            sign=np.sign(velocity@(p.chains[2][1][0]-ref))
            self.cone=np.zeros((1,8))
            self.cone[0,4:6]=[-sign,guard]
        # Directions are expressed in the moving finger basis.
        u,v=np.meshgrid(np.arange(24)*np.pi/12,np.arange(-6,7)*np.pi/12)
        self.axes=np.column_stack([(np.cos(u)*np.cos(v)).ravel(),
                                   (np.sin(u)*np.cos(v)).ravel(),np.sin(v).ravel()])
        self.axes=p.chains[0][0][1].apply(self.axes)
        self.segments=[]
        for d in [0,1,2]:
            self.segments.append([np.flatnonzero((sk.weights*(sk.ids==b)).sum(1)>.5)
                                  for b in sk.fingers[d]])
        self.barriers=[]
        support=p.x@self.axes.T
        for d in [0,1]:
            for a in [0,1,2]:
                for b in [0,1,2]:
                    left,right=self.segments[d][a],self.segments[d+1][b]
                    if a==0:
                        if d==0:continue
                        exposed=np.unique(sk.indices[sk.exposed])
                        left=np.intersect1d(left,exposed)
                        right=np.intersect1d(right,exposed)
                        if not len(left) or not len(right):continue
                    start=np.max(support[left].min(0)-support[right].max(0))*1000
                    if start<52:self.barriers.append((left,right,start))

    def xyz(self,z):
        return self.p.sk.forward(self.p.x,self.p.chains,self.p.change(z.reshape(2,4)))[0]

    def system(self,z,attract):
        p=self.p
        y=self.xyz(z)
        jac=np.stack([(self.xyz(z+v)-y)*1e5 for v in np.eye(8)*.01],axis=2)
        soft,hard=[],[]
        def add(j,b):hard.append((j,b))
        if self.cone is not None:add(self.cone,-self.cone@z)
        support=y@self.axes.T
        for left,right,start in self.barriers:
            distances=support[left].min(0)-support[right].max(0)
            idx=np.argmax(distances)
            dist=1000*distances[idx]
            if dist>8:continue
            axis=self.axes[idx]
            l=(support[left,idx]-support[left,idx].min())*1000
            r=(support[right,idx].max()-support[right,idx])*1000
            i=np.argsort(l)[:3]
            j=np.argsort(r)[:3]
            ai,bi=np.repeat(i,3),np.tile(j,3)
            a=np.einsum('i,jik->jk',axis,jac[left[ai]]-jac[right[bi]])
            desired=.75 if start>-.1 else max(.3,start+3.)
            add(a,desired-dist-l[ai]-r[bi])
        for f in p.fingers:
            ids=f.mobile
            x=y[ids]
            dist,index=p.surface.tree.query(x,workers=1)
            n=(x-p.surface.tree.data[index])/np.maximum(dist[:,None],1e-15)
            dist=dist*1000
            j=np.einsum('ij,ijk->ik',n,jac[ids])
            if attract:
                i=np.argmin(np.where(f.tip,dist,np.inf))
                soft.append((j[i],dist[i]-1.40))
            near=dist<10
            if near.any():
                add(j[near],1.10-dist[near])
                faces=p.sk.indices[f.faces]
                faces=faces[np.isin(faces,ids[near]).any(1)]
                # Cover face interiors and edge midpoints before the full triangle audit.
                sample=np.vstack([y[faces].mean(1),((y[faces]+y[np.roll(faces,1,axis=1)])*.5).reshape(-1,3)])
                derivative=np.vstack([jac[faces].mean(1),((jac[faces]+jac[np.roll(faces,1,axis=1)])*.5).reshape(-1,3,8)])
                dd,ii=p.surface.tree.query(sample,workers=1,distance_upper_bound=.005)
                close=dd<.005
                if close.any():
                    normals=(sample[close]-p.surface.tree.data[ii[close]])/np.maximum(dd[close,None],1e-15)
                    add(np.einsum('ij,ijk->ik',normals,derivative[close]),1.10-dd[close]*1000)
        return soft,hard

    def fit(self,guide=None,attract=True,iterations=16):
        target=np.zeros(8) if guide is None else guide.ravel()
        z=np.zeros(8)
        regularizer=.0005 if guide is None else (.04 if attract else 1.)
        weights=np.tile([1.15,1.,1.,1.2],2)*regularizer
        for it in range(iterations):
            soft,hard=self.system(z,attract)
            mat=np.diag(weights)
            linear=weights*(z-target)
            for j,b in soft:
                mat+=np.outer(j,j)
                linear+=j*b
            c=[]
            if hard:
                a=np.vstack([j for j,b in hard])
                b=np.concatenate([b for j,b in hard])
                c.append(dict(type='ineq',fun=lambda v:a@v-b,jac=lambda v:a))
            radius=3.5 if it<10 else 1.0
            if guide is not None and attract:
                # Limit jumps through a local box around an adjacent smoothed target.
                lo=np.maximum(self.lo,np.minimum(target-4,0))
                hi=np.minimum(self.hi,np.maximum(target+4,0))
            else:lo,hi=self.lo,self.hi
            bounds=list(zip(np.maximum(-radius,lo-z),np.minimum(radius,hi-z)))
            opt=minimize(lambda v:v@(mat@v+2*linear),np.zeros(8),method='SLSQP',
                         jac=lambda v:2*(mat@v+linear),constraints=c,bounds=bounds,
                         options=dict(ftol=1e-8,maxiter=60))
            if not opt.success:break
            z+=opt.x
            if np.max(abs(opt.x))<.04:break
        return z.reshape(2,4)

if __name__=='__main__':
    for k in '01':
        poses,states,report,cue=collect(Path(sys.argv[1]).resolve(),k,0)
        for t,p in poses.items():
            c=Coupled(p)
            z=c.fit()
            print(k,t,z.round(1).tolist(),[[m[x]for x in ['all','patch','allPairs']]for m in p.measure(z)],flush=True)
