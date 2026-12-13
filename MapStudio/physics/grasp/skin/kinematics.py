"""Offline wrist path and arm swivel solver. Distances m, angles radians."""
import numpy as np
from scipy.optimize import minimize, least_squares
from scipy.sparse import diags
from scipy.spatial.transform import Rotation as R
from scipy.spatial import ConvexHull


def dot(a,b):
    return (a*b).sum(-1)


def length(v):
    return np.linalg.norm(v,axis=-1)


def unit(v):
    return v/np.maximum(1e-14,length(v)[...,None])


def between(a,b):
    a,b=unit(a),unit(b)
    q=np.column_stack((np.cross(a,b),1+dot(a,b)))
    if np.any(length(q)<1e-6):
        raise ValueError("Opposite arm axes need a pole hint")
    return R.from_quat(q)


def local_directions(basis,count):
    i=np.arange(count)
    z=(i+.5)/count
    r=np.sqrt(1-z*z)
    a=i*np.pi*(3-np.sqrt(5))
    rays=np.column_stack((r*np.cos(a),r*np.sin(a),z))
    rays=np.vstack((np.eye(3),rays))
    return np.vstack((rays,-rays))@basis.T


def support_plane(movable,fixed,anchor,normal,reach_axis,count,clearance):
    # Planning only. Final measurements operate on every baked triangle.
    a,b=[x[ConvexHull(x).vertices] for x in [movable,fixed]]
    candidates=local_directions(anchor,count)
    candidates=np.vstack((candidates,normal,unit(a.mean(0)-b.mean(0))))
    gap=(b@candidates.T).max(0)-(a@candidates.T).min(0)+clearance
    alignment=candidates@normal
    # Prefer withdrawing along the authored exterior without extending the elbow.
    score=gap+.009*(1-alignment)+.035*np.maximum(0,candidates@reach_axis)**2
    k=score.argmin()
    return candidates[k],float(gap[k])


def regions(parts,points):
    # Partition by the median joint label. Include the complete face at all
    # boundaries, even where vertices have weights from different joints.
    by_joint={}
    for (_,labels,indices),v in zip(parts,points):
        code=np.sort(labels[indices],axis=1)[:,1]
        for k in np.unique(code):
            by_joint.setdefault(int(k),[]).append(v[np.unique(indices[code==k])])
    return [np.vstack(group) for group in by_joint.values()]


def region_planes(moving,fixed,anchor,normal,reach_axis,count,clearance,adjacent=None):
    # A convex support proxy per joint permits space between digits. For
    # every region pair one separating plane suffices. Pick a common branch
    # by finding the first feasible translation along each trial direction.
    rays=np.vstack((local_directions(anchor,count),normal))
    def bounds(p):
        if len(p)>180:
            p=p[ConvexHull(p).vertices]
        return p@rays.T
    def separation(moving,fixed):
        lo=np.stack([bounds(p).min(0) for p in moving])
        hi=np.stack([bounds(p).max(0) for p in fixed])
        return (hi[:,None]-lo[None]+clearance).reshape(-1,len(rays))
    depth=separation(moving,fixed)
    if adjacent is not None:
        # One plane per pair must work at both ends of the time interval.
        depth=np.maximum(depth,separation(*adjacent))
    depth=depth[depth.min(1)>-.12]
    if not len(depth):
        return []
    proj=rays@rays.T
    inv=np.divide(1,proj,out=np.full_like(proj,np.inf),where=proj>1e-10)
    t=np.zeros(len(rays))
    for _ in range(len(depth)+1):
        # In each ray column, skip over all currently intersected intervals.
        changed=False
        for d in depth:
            if d.min() < -np.max(t):
                continue
            mask=(d[:,None]-proj*t[None]).min(0)>1e-9
            if mask.any():
                leave=np.where(proj[:,mask]>1e-10,d[:,None]*inv[:,mask],np.inf).min(0)
                t[mask]=leave+1e-7
                changed=True
        if not changed:
            break
    merit=t+.004*(1-rays@normal)+.018*np.maximum(0,rays@reach_axis)**2
    k=merit.argmin()
    distance=t[k]
    ix=(proj[:,k]*distance-depth).argmax(1)
    # Collapse identical normals. Only the largest lower bound matters.
    return [(rays[j],float(depth[ix==j,j].max())) for j in np.unique(ix)]


def wrist_path(arm,free,planes,fps,settings):
    n=len(arm)
    shoulder,elbow,wrist=[arm[:,k,:3] for k in range(3)]
    span=length(shoulder-elbow)+length(elbow-wrist)
    limit=span-.00005
    original=wrist-shoulder
    F=np.eye(n)[:,free]
    t=fps*settings["tauSeconds"]
    d=np.diff(np.eye(n),axis=0)
    d2=np.diff(d,axis=0)
    # Track a smooth path in shoulder space, penalizing changes to the animation.
    h=np.eye(n)+(t*.45)**2*d.T@d+t**4*d2.T@d2
    H=F.T@h@F
    g=F.T@(t**4*d2.T@d2@original)*settings["acceleration"]
    jmap={k:i for i,k in enumerate(free)}
    rows=[(k,p) for k,group in planes.items() for p in group]
    N=np.zeros((len(rows),len(free)*3))
    b=np.empty(len(rows))
    for row,(k,(direction,bound)) in enumerate(rows):
        j=jmap[k]*3
        N[row,j:j+3]=direction
        b[row]=bound
    def objective(x):
        v=x.reshape(-1,3)
        return np.sum((.5*H@v+g)*v), (H@v+g).ravel()
    def feasible(x):
        p=original[free]+x.reshape(-1,3)
        return np.r_[N@x-b,limit[free]-length(p)]
    def derivative(x):
        e=-unit(original[free]+x.reshape(-1,3))
        return np.vstack((N,(np.eye(len(e))[:,:,None]*e[:,None]).reshape(len(e),-1)))
    guess=np.linalg.solve(H,-g).flatten()
    result=minimize(objective,guess,jac=True,method='SLSQP',
                    constraints=[dict(type="ineq",fun=feasible,jac=derivative)],
                    options={"ftol":1e-11,"maxiter":130})
    if not result.success or feasible(result.x).min() < -1e-6:
        raise ValueError("No reachable, separated wrist path under current planes: "+result.message)
    return wrist+F@result.x.reshape(-1,3)


def arm_pose(arm,target,swivel):
    # Same circle of possible elbow positions as the host two-bone solver.
    a,b,c=[arm[:,j,:3] for j in range(3)]
    first,second=length(b-a),length(c-b)
    axis=unit(target-a)
    distance=length(target-a)
    carry=between(c-a,axis)
    pole=carry.apply(b-a)
    pole=unit(pole-dot(pole,axis)[:,None]*axis)
    pole=R.from_rotvec(swivel[:,None]*axis).apply(pole)
    along=(first**2-second**2+distance**2)/(2*distance)
    radius=np.sqrt(np.maximum(0,first**2-along**2))
    elbow=a+along[:,None]*axis+radius[:,None]*pole
    upper=between(b-a,elbow-a)
    fore=between(upper.apply(c-b),target-elbow)*upper
    return elbow,upper*R.from_quat(arm[:,0,3:]),fore*R.from_quat(arm[:,1,3:])


def optimize_swivel(arm,wrist,window,settings):
    n=len(arm)
    hand=R.from_quat(arm[:,2,3:])
    middle=unit(arm[:,3,:3]-arm[:,2,:3])
    # Each residual group at t depends only on t-2 through t. Sparse derivatives
    # keep optimization small and independent of actor mesh resolution.
    old=arm[:,1,:3]-arm[:,0,:3]
    axis=unit(wrist-arm[:,0,:3])
    pole=between(arm[:,2,:3]-arm[:,0,:3],axis).apply(old)
    pole=unit(pole-dot(pole,axis)[:,None]*axis)
    desired=unit(dot(middle,axis)[:,None]*axis-middle)
    aligned=np.arctan2(dot(np.cross(pole,desired),axis),dot(pole,desired))
    def residual(x):
        swivel=np.zeros(n)
        swivel[window]=x
        elbow,upper,fore=arm_pose(arm,wrist,swivel)
        local=fore.inv()*hand
        bend=np.arccos(np.clip(dot(unit(wrist-elbow),middle),-1,1))
        def change(q):
            v=np.vstack((np.zeros((1,3)),(q[1:]*q[:-1].inv()).as_rotvec()))
            return v,np.vstack((np.zeros((1,3)),np.diff(v,axis=0)))
        u,du=change(upper)
        v,dv=change(local)
        # Preserve world hand rotations, distribute rapid axial changes upstream.
        w,dw=change(upper.inv()*fore)
        return np.column_stack((.55*np.sin(swivel/2), 2.25*np.maximum(0,bend-np.radians(settings["bendDeg"])),
            .21*bend,1.1*u,1.35*v,1.8*du,1.8*dv,.52*w,.7*dw)).ravel()
    width=len(residual(np.zeros(len(window))))//n
    S=diags([np.ones(n),np.ones(n-1),np.ones(n-2)],[0,-1,-2],shape=(n,n)).toarray()
    bound=np.radians(settings["swivelDeg"])
    def fit(seed):
        return least_squares(residual,seed,bounds=(-bound,bound),max_nfev=40,
                       jac_sparsity=np.repeat(S[:,window],width,axis=0),ftol=1e-6)
    x=min([fit(np.zeros(len(window))),fit(np.clip(aligned[window],-bound,bound))],key=lambda r:r.cost)
    output=np.zeros(n)
    output[window]=x.x
    return output
