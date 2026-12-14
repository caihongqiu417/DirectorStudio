"""Wrist surface counts and candidate rolls on top of a signed EX3 capture."""
from pathlib import Path
import sys
import tempfile

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'twistplane'))
from seam import (np, Rotation, read, save, need, sha, Seam, controls, unit, length,
                  read_surfaces, count, contacts, pairs, actual, Giver, shoulder, check_source)
from native import parse_project
from plan import added


def inputs(root,k):
    old = root/'swivel/host-gm4mfemp'
    new = root/'clavicle/host-3ger8pzi'
    cover = root/'clavicle/verify-7ccfd35ca1/review-r2phzj72'
    path = root/'collarcheck/native-6ediioc3'
    case = path/(k+'.collar.json')
    report = read(case)
    entry, = [i for i in read(path/'summary.json') if i['case']==k]
    need(report['mode']=='native' and sha(case)==entry['sha'],'wrong audit')
    for host,key in [(old,'ex2'),(new,'ex3')]:
        need(check_source(host,k,sha(host/(k+'.directorpack')))==report[key]==entry['bindings'][key],
             'source mismatch')
    doc,track = parse_project(new/(k+'.directorpack'),'EX3')
    cue, = doc['handoffs']
    need(track['control']==report['ex2']['copy'] and track['shoulder']==report['plan']
         and not cue['missOnPurpose'],'wrong baseline')
    changed = [item['tick'] for item in track['keys'] if item['give'].get('lift')]
    need(changed==report['changed'] and changed and min(changed)>cue['frame'],'unapproved edit')
    world = read(new/(k+'.world.json'))
    m = Giver(world,cue,slice(None))
    return old,new,cover,report,m,shoulder(world,cue)


def calibration(root,k):
    return Seam(root,root/'exchange/host-h1j4nwdn',root/'swivel/host-fxe6jutl',
                root/'armcover/verify-82aa944b42/review-wlv3r1_9',k)


def candidate_pairs(vertices,bound,split):
    # Every point swept by the vertex lies within the chord length for the
    # entire allowed rotation. Inflate each box, including the hand side.
    lo = (vertices-bound[:,:,None]).min(axis=1)
    hi = (vertices+bound[:,:,None]).max(axis=1)
    boxes = np.stack((lo,(lo+hi)*.5,hi),axis=1)
    found = list(pairs(boxes[:split],boxes[split:],0.))
    if not found:
        return np.empty(0,int),np.empty(0,int)
    return tuple(np.concatenate(q) for q in zip(*found))


def compact(vertices,split,a,b):
    ia,x = np.unique(a,return_inverse=True)
    ib,y = np.unique(b,return_inverse=True)
    return np.r_[ia,ib+split],len(ia),x,y


def table(v,split,labels):
    choices = list(pairs(v[:split],v[split:],0.))
    if not choices:
        return {}
    a,b = [np.concatenate(q) for q in zip(*choices)]
    return contacts(*count(v[:split],v[split:],a,b),labels)


class Probe:
    """Use actual EX3 as the rest surface. Angles follow Unity numeric xyz."""
    def __init__(self,vertices,split,labels,axis,delta,err,max_deg):
        self.axis = axis
        self.max_deg = max_deg
        radius = length(np.cross(delta,axis))
        bound = 2*np.sin(np.radians(max_deg*.5))*radius+1.e-8
        a,b = candidate_pairs(vertices,bound,split)
        sel,self.n,self.a,self.b = compact(vertices,split,a,b)
        need(len(sel)>0,'no candidates')
        self.selected = sel
        self.split = split
        self.err = float(err[sel].max())
        self.labels = labels[0][sel[:self.n]],labels[1][sel[self.n:]-split]
        self.rest = vertices[sel]
        self.arm = delta[sel]
        self.cache = {}

    def scan(self,degree):
        need(abs(degree)<=self.max_deg+1.e-8,'outside tested envelope')
        if degree in self.cache:
            return self.cache[degree]
        r = Rotation.from_rotvec(np.radians(degree)*self.axis).as_matrix()
        p = self.rest+self.arm@(r-np.eye(3)).T
        x,y = count(p[:self.n],p[self.n:],self.a,self.b)
        result = contacts(x,y,self.labels)
        self.cache[degree] = result
        return result


def surfaces(root,old,new,cover,k,slot):
    pair = []
    for label,host in [('previous',old),('trial',new)]:
        path = cover/(k+'-'+label+'.json')
        meta = read(path)
        need(meta['caps'] in read(new/'covers.json') and meta['caps']['file']==
             (('parent/' if label=='previous' else '')+k+'.arms.gz'),'bad arm path')
        pair.append(read_surfaces(root,host,new,k,path,slot))
    a,al,ah,s = pair[0]
    b,bl,bh,v = pair[1]
    need(s==v and np.array_equal(al,bl) and np.array_equal(ah,bh) and a.shape==b.shape,
         'unmatched surfaces')
    return a,b,(al,ah),s


def make(root,k,grid,other=False):
    old,new,cover,report,m,clav = inputs(root,k)
    slot = controls(root,k)[3][0]
    cal = calibration(root,('1' if k=='0' else '0') if other else k)
    a,b,labels,w = surfaces(root,old,new,cover,k,slot)
    need(slot==cal.slot and all(np.array_equal(x,y) for x,y in zip(labels,cal.labels))
         and (other or cal.section==w),'calibration topology')
    baseline = actual(cover,k,'previous',slot)
    current = actual(cover,k,'trial',slot)
    section = range(w.start,w.stop)
    prior = Giver(read(old/(k+'.world.json')),controls(root,k)[1],w)
    predicted = ((m.lower[w].as_matrix()-prior.lower.as_matrix())@cal.coeff).transpose(0,2,1).reshape(b.shape)
    residual = length(b-a-predicted).max(2)*1000.
    rows = []
    for t in section:
        i = t-w.start
        need(table(a[i],cal.count,labels)==baseline[t] and table(b[i],cal.count,labels)==current[t],
             ('actual seam mismatch',t))
        if t not in report['changed']:
            need(baseline[t]==current[t],'unplanned seam')
            continue
        delta = (m.lower[t].as_matrix()@cal.coeff).T.reshape(b[i].shape)
        p = Probe(b[i],cal.count,labels,unit(m.c[t]-m.b[t]),delta,
                  np.maximum(residual[i],cal.err),max(abs(grid)))
        need(p.err<.005 and p.scan(0.)==current[t],('invalid model',t,p.err))
        estimates = [p.scan(v) for v in grid]
        rows.append(dict(tick=t,ex2=baseline[t],ex3=current[t],estimates=estimates,errorMm=p.err))
        good = [j for j,y in enumerate(estimates) if not added(y,baseline[t]) and not added(y,current[t])]
        intervals = [(float(grid[group[0]]),float(grid[group[-1]])) for group in
                     np.split(good,np.flatnonzero(np.diff(good)>1)+1) if len(group)]
        print(k,t,'added',added(current[t],baseline[t]),'guard',round(p.err,6),intervals,flush=True)
    need([r['tick'] for r in rows]==report['changed'],'missing coverage')
    return dict(copy=report['ex3']['copy'],prior=report['ex2']['copy'],grid=grid.tolist(),
                fit='cross' if other else 'local',rows=rows)


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    area = root/'cufffit'
    area.mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix='grid-',dir=area))
    print(out,flush=True)
    for k in '01':
        data = make(root,k,np.arange(-100,101)/20.,'--other' in sys.argv)
        save(out/(k+'.seam.json'),data)
