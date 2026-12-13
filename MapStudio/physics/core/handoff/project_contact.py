"""Offline small translations of a held object against fixed surface samples.

All units are metres and seconds. No authored trajectory, event timings or
actor names enter these geometric constraints. Never modifies its arguments.
"""
import numpy as np
from scipy.optimize import minimize


def directions(n):
    k = np.arange(n)
    z = (k+.5)/n
    r = np.sqrt(1-z*z)
    phi = k*np.pi*(3-np.sqrt(5))
    half = np.vstack([np.eye(3),np.stack((r*np.sin(phi),r*np.cos(phi),z),1)])
    return np.vstack([half,-half])


def obstacles(a,b):
    """Forbidden translations of B relative to A as projected intervals."""
    ea = np.roll(a,-1,axis=1)-a
    eb = np.roll(b,-1,axis=1)-b
    na = np.cross(ea[:,0],ea[:,1])[:,None]
    nb = np.cross(eb[:,0],eb[:,1])[:,None]
    cross = np.cross(ea[:,:,None],eb[:,None]).reshape(-1,9,3)
    # Both face normals, nine edge pairs and in-plane axes for coplanar faces.
    axes = np.concatenate([na,nb,cross,np.cross(ea,na),np.cross(eb,nb)],axis=1)
    norm = np.linalg.norm(axes,axis=2,keepdims=True)
    axes /= np.where(norm>0,norm,1)
    pa = np.einsum("nkd,nvd->nkv",axes,a)
    pb = np.einsum("nkd,nvd->nkv",axes,b)
    low = pa.min(2)-pb.max(2)
    high = pa.max(2)-pb.min(2)
    return axes,low,high


def nearest_exit(axes,lo,hi,radius,rays):
    """First admissible ray point beyond the union of all forbidden intervals."""
    if not np.any(((lo<=0)&(hi>=0)).all(1)):
        return np.zeros(3)
    best = None
    # Bound peak memory on high polygon counts.
    for start in range(0,len(rays),16):
        rays16 = rays[start:start+16]
        dots = np.einsum("nki,ri->nkr",axes,rays16)
        parallel = np.abs(dots)<1e-12
        inv = 1/np.where(parallel,1,dots)
        a = inv*lo[:,:,None]
        b = inv*hi[:,:,None]
        enter = np.where(parallel,-np.inf,np.minimum(a,b)).max(1)
        leave = np.where(parallel,np.inf,np.maximum(a,b)).min(1)
        excluded = (parallel&((lo>0)|(hi<0))[:,:,None]).any(1)
        usable = (enter<=leave)&(leave>=0)&(enter<=radius)&~excluded
        for i,ray in enumerate(rays16):
            w = usable[:,i]
            p,q = enter[w,i],leave[w,i]
            r = 0.
            for k in np.argsort(p):
                if p[k]>r:
                    break
                r = max(r,q[k]+1e-8)
                if r>radius:
                    break
            if r<=radius:
                best = r*ray
                radius = r
    return best


def contact_branch(hands,prop,query,rays,radius,spacing):
    """Keep one separating half-space per nearby pair around a feasible seed."""
    a,b = [],[]
    threshold = radius+spacing
    lo,hi = prop.min((0,1)),prop.max((0,1))
    for hand in hands:
        if np.any(hand.min((0,1))>hi+threshold) or np.any(hand.max((0,1))<lo-threshold):
            continue
        delta = np.maximum(0,np.maximum(hand.min(1)-hi,lo-hand.max(1)))
        hand = hand[np.einsum("ij,ij->i",delta,delta)<=threshold**2]
        if len(hand):
            for i,j in query(hand,prop,threshold):
                a.append(hand[i])
                b.append(prop[j])
    if not a:
        return np.zeros(3),None
    axes,low,high = obstacles(np.vstack(a),np.vstack(b))
    keep = ((low<=threshold)&(high>=-threshold)).all(1)
    axes,low,high = axes[keep],low[keep],high[keep]
    seed = nearest_exit(axes,low-spacing,high+spacing,radius,rays)
    if seed is None:
        # Explicit rejection. No substitution of an earlier trajectory.
        return None,None
    projected = axes@seed
    up,down = projected-high,low-projected
    row = np.arange(len(axes))
    col = np.maximum(up,down).argmax(1)
    positive = up[row,col]>down[row,col]
    normals = axes[row,col]*np.where(positive[:,None],1,-1)
    bounds = np.where(positive,high[row,col],-low[row,col])+spacing
    assert np.all(normals@seed>=bounds-1e-10)
    return seed,(normals,bounds)


def smooth(branches,fps,seconds,radius,spacing):
    """Constrained temporal smoothing, preserving the current separating axes.

    Minimize squared position, speed and acceleration costs in the dual.
    An independent per-frame line search keeps the hard displacement cap.
    """
    n = len(branches)
    table = [i for i,(seed,_) in enumerate(branches) if seed is not None]
    seeds = np.array([np.zeros(3) if seed is None else seed for seed,_ in branches])
    if not table or not np.any(seeds):
        return seeds
    ticks,axes,bounds = [],[],[]
    for i,(_,bound) in enumerate(branches):
        if bound is not None:
            a,b = bound
            ticks.extend([i]*len(b))
            axes.extend(a)
            bounds.extend(b)
    # Internal millimetres improve convergence tolerances.
    ticks,axes,bounds = np.array(ticks),np.array(axes),np.array(bounds)*1000
    e = np.eye(n)
    d = np.diff(e,axis=0)*seconds*fps
    dd = np.diff(d,axis=0)*seconds*fps
    h = e+d.T@d+dd.T@dd
    inv = np.zeros_like(h)
    mask = np.ix_(table,table)
    inv[mask] = np.linalg.inv(h[mask])

    def displacement(lam):
        force = np.array([np.bincount(ticks,axis*lam,minlength=n) for axis in axes.T]).T
        return inv@force

    def dual(lam):
        x = displacement(lam)
        projection = np.einsum("ij,ij->i",axes,x[ticks])
        return float((.5*projection-bounds)@lam),projection-bounds

    result = minimize(dual,np.zeros(len(bounds)),method="L-BFGS-B",jac=True,
                      bounds=[(0,None)]*len(bounds),
                      options={"maxiter":250,"gtol":1e-7,"ftol":1e-12})
    candidate = displacement(result.x)/1000
    answer = seeds.copy()
    for i in table:
        seed,limits = branches[i]
        x = candidate[i]
        if limits is not None:
            a,b = limits
            # Clip only the infeasible portion of the update. The seed is
            # feasible and all retained half-spaces are convex.
            dx = x-seed
            step = a@dx
            approach = step<0
            if np.any(approach):
                slack = a@seed-b+.5*spacing
                alpha = np.clip(np.min(slack[approach]/-step[approach]),0,1)
                x = seed+alpha*dx
        if np.linalg.norm(x)<=radius:
            answer[i] = x
        else:
            l,r = 0.,1.
            for _ in range(25):
                t = (l+r)/2
                if np.linalg.norm(seed+t*(x-seed))<=radius:
                    l = t
                else:
                    r = t
            answer[i] = seed+l*(x-seed)
    return answer
