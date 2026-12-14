"""Stream read-only Player archives. Re-measure all six hand pairs and four hand-prop pairs."""
from compression import zstd
from pathlib import Path
from itertools import combinations
import hashlib,json,struct,sys,os,tempfile,zipfile

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[2]/'grasp'))
from clearance import np,cKDTree,narrow,pairs

def digest(b): return hashlib.sha256(b).hexdigest()
def load(p): return json.loads(p.read_bytes())
def save(p,x):
    with p.open('x',encoding='utf8') as out:
        json.dump(x,out,ensure_ascii=False,allow_nan=False,separators=(',',':'))
def need(v,message):
    if not v: raise ValueError(message)

def read_frame(f,tick,hasher):
    parts=[]
    def fetch(n):
        b=f.read(n)
        need(len(b)==n,'truncated triangles')
        hasher.update(b)
        parts.append(b)
        return b
    def integer():return struct.unpack('<i',fetch(4))[0]
    need(integer()==tick,'wrong frame')
    meshes=[]
    for _ in range(5):
        labels=[]
        tri=[]
        for _ in range(integer()):
            name=fetch(integer()).decode('utf8')
            count=integer()
            labels.extend([name]*count)
            tri.append(np.frombuffer(fetch(36*count),'<f4').reshape(count,3,3))
        meshes.append(Mesh(np.vstack(tri).astype('f8'),labels))
    return meshes,digest(b''.join(parts))

class Mesh:
    def __init__(self,points,labels,indices=None):
        self.tri=points
        self.labels=labels
        self.index=np.arange(len(points)) if indices is None else indices
        self.lo=points.min(axis=1)
        self.hi=points.max(axis=1)
        self.bounds=(self.lo.min(axis=0),self.hi.max(axis=0))
    def face(self,i):
        idx=int(self.index[i])
        return dict(index=idx,material=self.labels[idx],vertices=self.tri[i].tolist())
    def select(self,bounds,limit):
        lo,hi=bounds
        return np.flatnonzero(np.all((self.hi>=lo-limit)&(self.lo<=hi+limit),axis=1))

def box_gap(a,b):
    return float(np.linalg.norm(np.maximum(0,np.maximum(a[0]-b[1],b[0]-a[1]))))

def gap(a,b,limit=.016):
    bound=box_gap(a.bounds,b.bounds)
    if bound>limit:return dict(lowerMm=1000*bound,pairs=0)
    # Exclude far triangles before building the KD tree. The cap never excludes
    # a closer triangle than the first known vertex pair.
    ai,bi=a.select(b.bounds,limit),b.select(a.bounds,limit)
    if not len(ai) or not len(bi):return dict(lowerMm=1000*limit,pairs=0)
    x,y=a.tri[ai],b.tri[bi]
    cap=min(cKDTree(x.reshape(-1,3)).query(y.reshape(-1,3),workers=1)[0].min()+1e-9,limit)
    best=np.inf
    crossed=0
    witness=None
    ii,jj=[],[]
    for i,j in pairs(x,y,cap):
        ii.append(i)
        jj.append(j)
    if ii:
        i,j=np.concatenate(ii),np.concatenate(jj)
        for first in range(0,len(i),20000):
            left,right=i[first:first+20000],j[first:first+20000]
            sq,cross=narrow(x[left],y[right])
            crossed+=int(cross.sum())
            k=int(np.argmin(sq))
            if sq[k]<best:
                best=sq[k]
                witness=[a.face(ai[left[k]]),b.face(bi[right[k]])]
    if best>limit*limit:return dict(lowerMm=limit*1000,pairs=0)
    return dict(mm=float(np.sqrt(best)*1000),pairs=crossed,witness=witness)

def hand_name(h):return h['actor']+'.'+h['hand']
def endpoints(cue,hands):
    keys=[hand_name(h) for h in hands]
    giver=keys.index(cue['giver']+'.'+cue['giverHand'])
    receiver=keys.index(cue['receiver']+'.'+cue['receiverHand'])
    return dict(giver=[giver,4],receiver=[receiver,4],hands=sorted([giver,receiver]))

def capture(root,k,base):
    if base:
        source=root/'early/validation-06gibi7p'
        prefix='early'+k+'-before'
        audit=load(root/'early/audit-f1euzx4m'/(k+'.json'))
        archive=source/(prefix+'.bin')
        sweep=None
        expected=audit['source']
        prior=audit['before']['frames']
    else:
        audit=load(root/'retreat/audit-8xd6thc9'/(k+'.json'))
        source=root/'retreat'/audit['mesh']
        prefix=k
        archive=source/(k+'.bin.zst')
        expected=audit['copy']
        prior=audit['rows']
        swept=source/(k+'.sweep.json')
        sweep=load(swept)
        need(audit['clear'] and audit['rewind'] and digest(swept.read_bytes())==audit['sweep'],'sweep binding')
    run=load(source/'run.json')
    pack=source/(prefix+'.directorpack')
    states=source/(prefix+'.states.json')
    need(run['nullGfx'] and digest(pack.read_bytes())==expected,'wrong package')
    if base:
        need(run['rewindChecked'] and expected in run['inputs'].values(),'early capture not checked')
    else:
        info=run['inputs'][k]
        need(info['copy']==expected and info['states']==audit['states']==digest(states.read_bytes()),'wrong capture')
    with zipfile.ZipFile(pack) as z:
        doc=json.loads(z.read('project.director'))
    cue,=doc['handoffs']
    saved=load(states)['states']
    n=doc['duration']
    need(len(saved)==len(prior)==n,'incomplete frames')
    hands=saved[0]['row']['hands']
    order=[hand_name(h) for h in hands]
    main=endpoints(cue,hands)
    entries=dict(main)
    for pair in combinations(range(5),2):
        if list(pair) not in main.values():entries['pair'+''.join(map(str,pair))]=list(pair)
    rows=[]
    hasher=hashlib.sha256()
    with (open(archive,'rb') if base else zstd.open(archive,'rb')) as f:
        for tick,state in enumerate(saved):
            frame=state['row']
            need(frame['tick']==tick and [hand_name(h) for h in frame['hands']]==order,'wrong hand order')
            meshes,framehash=read_frame(f,tick,hasher)
            if not base:need(state['geometry']==framehash,'wrong geometry')
            row=dict(tick=tick,geometry=framehash,owner=frame['owner'],reportedContact=frame['contact'],
                     gripApplied=frame['gripApplied'],surfaceGap=frame['surfaceGap'],giverGuideMm=state['give'],
                     receiverGuideMm=state['take'],distances={})
            for key,(i,j) in entries.items():
                m=gap(meshes[i],meshes[j])
                row['distances'][key]=m
                if base:
                    old=prior[tick]
                    expected_count=old['skin'][order[i]]['pairs'] if j==4 else old['handPairs'][order[i]+'|'+order[j]]
                    need(m['pairs']==expected_count,('cross count',key,tick,m['pairs'],expected_count))
                elif j==4:
                    d=prior[tick]['after'][i]
                    m['padMm']=d['padMm']
                    if 'mm' in m:need(abs(m['mm']-d['skinMm'])<.002,('distance',key,tick,m['mm'],d['skinMm']))
                    else:need(d['skinMm']+.002>=m['lowerMm'],'bad lower bound')
            rows.append(row)
        need(not f.read(1),'extra data')
    if not base:
        need(hasher.hexdigest()==info['vertices']==audit['vertices'],'wrong vertices')
        need(len(sweep)==n-1 and all(v['tick']==t and not v['rows'] for t,v in enumerate(sweep)),'not clear')
    return dict(schema='cine/contact-evidence@1',copy=expected,states=digest(states.read_bytes()),
        vertices=hasher.hexdigest(),fps=doc['fps'],duration=n,order=order+['prop:'+cue['prop']],
        rolePairs=entries,cue={k:cue[k] for k in ['frame','carryStart','carryEnd','missOnPurpose']},
        sweep=None if base else dict(sha=audit['sweep'],model='linear',intervals=len(sweep),clear=True),
        source=str(archive.relative_to(root).as_posix()),rows=rows)

if __name__=='__main__':
    root=Path(sys.argv[1]).resolve()
    out=Path(tempfile.mkdtemp(prefix='raw-',dir=root/'releaseaudit'))
    print(out,flush=True)
    for base in [False,True]:
        for i in '01':
            evidence=capture(root,i,base)
            name=i+('.early' if base else '.retreat')
            save(out/(name+'.json'),evidence)
            print(name,sum(r['pairs'] for f in evidence['rows'] for r in f['distances'].values()),flush=True)
