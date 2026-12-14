"""Predict first-order skinned response from two measured actor passes."""
import sys, gzip, struct, json
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'armplane'))
from fit import (Giver, np, Rotation, read, need, sha, save, length, unit,
                 check_source, controls, angle, tempfile)
from native import dynamics, shoulder, temporal_twist
from solve import triangles, pairs, frames


def arm_faces(path,info,slot):
    need(sha(path)==info['sha'],'changed arm capture')
    with gzip.open(path,'rb') as f:
        def num():
            return struct.unpack('<i',f.read(4))[0]
        def text():
            n = 0
            for i in range(5):
                byte = f.read(1)[0]
                n += (byte&127)<<(7*i)
                if byte<128:
                    return f.read(n).decode('utf8')
            raise ValueError('invalid string')
        first,last = info['first'],info['last']
        need(num()==0x41524d31 and num()==first and num()==last,'wrong coverage')
        f.read(4)
        names = [text(),text()]
        need(num()==0,'skipped renderers')
        meshes = []
        for i in range(num()):
            actor = num()
            text(),text()
            meshes.append((actor,[(str(i)+':'+text(),num()) for _ in range(num())]))
        point = np.dtype([('id','<i4'),('xyz','<f4',3)])
        face = np.dtype([('id','<i4'),('group','u1'),('ix','<i4',3)])
        for t in range(first,last+1):
            need(num()==t,'wrong tick')
            text()
            for _ in range(4):
                f.read(56)
                f.read(((num()+511)//512)*12)
            out,labels = [],[]
            for actor,parts in meshes:
                points = np.frombuffer(f.read(num()*point.itemsize),point)
                for name,size in parts:
                    faces = np.frombuffer(f.read(num()*face.itemsize),face)
                    if actor!=slot//2:
                        continue
                    selected = faces[faces['group']==1+slot%2]
                    if len(selected):
                        out.append(points['xyz'][selected['ix']])
                        labels.extend([name]*len(selected))
            yield t,np.concatenate(out).astype(float),labels
        need(not f.read(1),'extra arm data')


def read_surfaces(root,host,latest,k,summary,slot):
    meta = read(summary)
    receipt = check_source(host,k,sha(host/(k+'.directorpack')))
    need(meta['receipt']==receipt,'wrong measurement')
    info = meta['caps']
    arm = list(arm_faces(latest/info['file'],info,slot))
    both = []
    for t,f in frames(root,k,host,receipt['copy']):
        if info['first']<=t<=info['last']:
            tick,a,alabel = arm[t-info['first']]
            hand = triangles(f,slot)
            hlabel = [name for name,n,_ in f.groups[slot][2] for _ in range(n)]
            need(tick==t and alabel==arm[0][2],'surface index')
            both.append(np.concatenate([a,hand]))
    return np.array(both),np.array(alabel),np.array(hlabel),slice(info['first'],info['last']+1)


def skew(x,y):
    return np.cross(x,y)


def dot(x,y):
    return np.einsum('ij,ij->i',x,y)


def pierce(a,b):
    # Strict interior test matching Sweep.Pierce, excluding boundary touches.
    n = skew(b[:,1]-b[:,0],b[:,2]-b[:,0])
    epsilon = 1e-10*length(n)
    passed = np.zeros(len(a),bool)
    for i in range(3):
        p,q = a[:,i],a[:,(i+1)%3]
        x,y = dot(p-b[:,0],n),dot(q-b[:,0],n)
        active = (np.minimum(x,y)<-epsilon)&(np.maximum(x,y)>epsilon)&(epsilon>=1e-27)
        if not active.any():
            continue
        where = p+(q-p)*(x/np.where(x==y,1.,x-y))[:,None]
        for j in range(3):
            e = b[:,(j+1)%3]-b[:,j]
            active &= dot(skew(e,where-b[:,j]),n)>epsilon*length(e)
        passed |= active
    return passed


def predict_coeff(previous,trial,source,target):
    # The arm's wrist pivot equals C for both passes, hence the contribution
    # of the forearm weights is (R1-R0) times a constant local vector.
    diff = trial-previous
    X = target.lower.as_matrix()-source.lower.as_matrix()
    flat = diff.reshape(len(diff),-1,3).transpose(0,2,1)
    def solve(mask):
        a = X[mask].reshape(-1,3)
        need(np.linalg.matrix_rank(a)==3,'no independent forearm swings')
        return np.linalg.pinv(a)@flat[mask].reshape(len(a),-1)
    shape = trial.shape[1:]
    residual = []
    for side in (0,1):
        test = np.arange(len(X))%2==side
        estimate = solve(~test)
        err = (X[test]@estimate-flat[test]).transpose(0,2,1).reshape((-1,)+shape)
        residual.append(length(err).max(axis=(0,2))*1000)
    return solve(np.ones(len(X),bool)),np.max(residual,axis=0)


def count(arm,hand,left,right):
    a,b = arm,hand
    i,j = left,right
    x,y = a[i],b[j]
    active = np.all((x.max(1)>=y.min(1))&(y.max(1)>=x.min(1)),axis=1)
    x,y = x[active],y[active]
    select = pierce(x,y)|pierce(y,x)
    return i[active][select],j[active][select]


def contacts(a,b,labels):
    return {str(k):int(n) for k,n in zip(*np.unique(np.char.add(np.char.add(labels[0][a],'|'),
                                                             labels[1][b]),return_counts=True))}


def actual(cover,k,name,slot):
    issues = json.loads(gzip.decompress((cover/(k+'-'+name+'.issues.json.gz')).read_bytes()))
    return {u['tick']:{e['left']+'|'+e['right']:e['count'] for e in u['contacts']}
            for u in issues if u['a']==slot and u['b']==slot+4}


class Seam:
    def __init__(self,root,prior,host,cover,k):
        doc,cue,rows,slots,copy,_ = controls(root,k)
        self.slot = slots[0]
        self.changes = read(cover/(k+'-change.json'))
        a,al,ah,w = read_surfaces(root,prior,host,k,cover/(k+'-previous.json'),self.slot)
        b,bl,bh,v = read_surfaces(root,host,host,k,cover/(k+'-trial.json'),self.slot)
        need(w==v and np.array_equal(al,bl) and np.array_equal(ah,bh),'different topology')
        self.previous,self.trial = a,b
        self.labels = (al,ah)
        self.section = w
        self.count = len(al)
        self.before,self.after = (actual(cover,k,j,self.slot) for j in ('previous','trial'))
        self.old = Giver(read(prior/(k+'.world.json')),cue,w)
        self.new = Giver(read(host/(k+'.world.json')),cue,w)
        self.model = Giver(read(host/(k+'.world.json')),cue,slice(None))
        self.shoulder = shoulder(read(host/(k+'.world.json')),cue)
        self.coeff,self.err = predict_coeff(a,b,self.old,self.new)
        self.delta = self.new.lower.as_matrix()@self.coeff
        self.cache = {}
        self.near = []

    def scan(self,i,deg,old=False):
        key = (i,float(deg),old)
        if key in self.cache:
            return self.cache[key]
        p = self.trial[i] if not old else self.previous[i]
        if deg:
            axis = unit(self.new.c[i]-self.new.b[i])
            d = Rotation.from_rotvec(np.radians(deg)*axis).as_matrix()-np.eye(3)
            p = p+(d@self.delta[i]).T.reshape(p.shape)
        x,y = p[:self.count],p[self.count:]
        ids = list(pairs(x,y,0.))
        if not ids:
            return {}
        a,b = [np.concatenate(q) for q in zip(*ids)]
        self.near.extend([self.err[a].max(),self.err[b+self.count].max()])
        out = contacts(*count(x,y,a,b),self.labels)
        self.cache[key] = out
        return out

    def verify(self):
        for i in range(len(self.trial)):
            t = self.section.start+i
            for old,table in [(True,self.before),(False,self.after)]:
                m = self.scan(i,0.,old)
                need(m==table[t],(t,m,table[t]))
        return max(self.near)


def table(root,prior,current,cover,k,out):
    s = Seam(root,prior,current,cover,k)
    print(k,'checked previous and current',s.verify(),flush=True)
    grid = np.arange(-5.,5.01,.5)
    rows = []
    for i in range(len(s.trial)):
        t = s.section.start+i
        estimates = [s.scan(i,d) for d in grid]
        rows.append(dict(tick=t,prior=s.before[t],actual=s.after[t],estimates=estimates))
    print(k,'largest split error in broad phase',max(s.near),flush=True)
    need(max(s.near)<.005,'invalid forearm-only seam forecast')
    save(out/(k+'.seam.json'),dict(prior=sha(prior/(k+'.directorpack')),trial=sha(current/(k+'.directorpack')),
        changes=sha(cover/(k+'-change.json')),source=sha(current/'covers.json'),
        grid=grid.tolist(),residualMm=max(s.near),globalResidualMm=float(s.err.max()),rows=rows))


if __name__=='__main__':
    root,prior,current,cover = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='grid-',dir=root/'twistplane'))
    print(out,flush=True)
    for k in '01':
        table(root,prior,current,cover,k,out)
