"""CPU audit of final skin, including edge-to-edge minima and crossing materials."""
from collections import Counter
from scipy.spatial import cKDTree
from readback import SOURCE, load, write, topology, integer, poses, np


def dot(a,b):
    return np.einsum("ij,ij->i",a,b)


def norm2(a):
    return dot(a,a)


def faces(parts,v):
    tri, materials = [], []
    for (name, _, indices), points in zip(parts,v):
        tri.append(points[indices])
        materials += [name]*len(indices)
    return np.vstack(tri), np.array(materials)


def pairs(a,b,bound):
    # Every triangle is contained in its enclosing sphere and AABB. Preserve
    # candidates up to the archived vertex-face upper bound plus rounding.
    ac,bc = a.mean(1),b.mean(1)
    ar,br = (np.linalg.norm(t-c[:,None],axis=2).max(1) for t,c in [(a,ac),(b,bc)])
    amin,amax,bmin,bmax = a.min(1),a.max(1),b.min(1),b.max(1)
    delta = np.maximum(0,np.maximum(amin.min(0)-bmax,bmin-amax.max(0)))
    keep = np.flatnonzero(norm2(delta)<=bound**2)
    tree = cKDTree(ac)
    for start in range(0,len(keep),256):
        k = keep[start:start+256]
        found = tree.query_ball_point(bc[k],bound+ar.max()+br[k],workers=1)
        j = np.repeat(k,[len(i) for i in found])
        if not len(j):
            continue
        i = np.concatenate(found).astype(int)
        delta = np.maximum(0,np.maximum(amin[i]-bmax[j],bmin[j]-amax[i]))
        ok = norm2(delta)<=bound**2
        if ok.any():
            yield i[ok], j[ok]


def narrow(a,b):
    gap = np.full(len(a),np.inf)
    cross = np.zeros(len(a),bool)
    for source,target in [(a,b),(b,a)]:
        o = target[:,0]
        u,v = target[:,1]-o,target[:,2]-o
        n = np.cross(u,v)
        nn = norm2(n)
        def inside(p):
            x = dot(np.cross(p,v),n)
            y = dot(np.cross(u,p),n)
            return (nn>1e-32)&(x>=0)&(y>=0)&(x+y<=nn)
        for j in range(3):
            p = source[:,j]-o
            d = dot(p,n)
            gap = np.minimum(gap,np.where(inside(p),d*d/np.maximum(nn,1e-32),np.inf))
            edge = source[:,(j+1)%3]-source[:,j]
            den = dot(edge,n)
            t = -d/np.where(den==0,1,den)
            cross |= (den!=0)&(t>=0)&(t<=1)&inside(p+t[:,None]*edge)
    # Edge pairs, including endpoints, parallel segments and interior optima.
    for i in range(3):
        p = a[:,i]
        u = a[:,(i+1)%3]-p
        uu = np.maximum(norm2(u),1e-30)
        for j in range(3):
            q = b[:,j]
            v = b[:,(j+1)%3]-q
            vv = np.maximum(norm2(v),1e-30)
            w = p-q
            uw,vw,uv = dot(u,w),dot(v,w),dot(u,v)
            for delta in [w-v*np.clip(vw/vv,0,1)[:,None],w+u*np.clip(-uw/uu,0,1)[:,None]]:
                gap = np.minimum(gap,norm2(delta))
            det = uu*vv-uv**2
            s = (uv*vw-vv*uw)/np.maximum(det,1e-32)
            t = (uu*vw-uv*uw)/np.maximum(det,1e-32)
            ok = (det>1e-32)&(s>=0)&(t>=0)&(s<=1)&(t<=1)
            gap = np.minimum(gap,np.where(ok,norm2(w+s[:,None]*u-t[:,None]*v),np.inf))
    gap[cross] = 0
    return gap,cross


def measure(left,right,archive):
    a,ma = left
    b,mb = right
    bound = (archive["gapUpperBoundMm"]+.001)/1000
    best,who = np.inf,None
    counts = Counter()
    for i,j in pairs(a,b,bound):
        gap,cross = narrow(a[i],b[j])
        ix = np.argmin(gap)
        if gap[ix]<best:
            best = gap[ix]
            who = [str(ma[i[ix]]),str(mb[j[ix]])]
        counts.update(str(ma[x])+" / "+str(mb[y]) for x,y in zip(i[cross],j[cross]))
    assert best <= bound**2
    # CGAL remains authoritative on coplanar or degenerate intersections.
    assert sum(counts.values()) == archive["trianglePairs"], (counts,archive)
    return dict(minimumMm=round(float(np.sqrt(best))*1000,5),nearest=who,crossings=dict(counts))


def main():
    skin = load(SOURCE/"四手与道具三角面.json")
    output = {}
    for name,take in skin.items():
        if "frames" not in take:
            continue
        with (SOURCE/(name+"-四手.bin")).open("rb") as f:
            hands = [topology(f) for _ in take["order"]]
            assert integer(f)==len(take["frames"])
            results = []
            for k,row in enumerate(take["frames"]):
                vertices = [poses(f,h) for h in hands]
                if 17<=k<=32:
                    m = measure(faces(hands[0],vertices[0]),faces(hands[3],vertices[3]),row["performingHands"])
                    results.append(dict(frame=k,**m))
                    print(name,k,m["minimumMm"],sum(m["crossings"].values()),flush=True)
            output[name] = results
    write("clearance.json",output)


if __name__=="__main__":
    main()
