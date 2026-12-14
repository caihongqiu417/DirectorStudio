"""Evaluate small rotations of the displayed prop and correct the resulting release error."""
from probe import *
import numpy as np
from scipy.spatial.transform import Rotation

def vec(p):return np.array([p[k] for k in 'xyz'])
def unit(x):return x/np.linalg.norm(x)
def point(v):return dict(zip('xyz',map(float,v)))
def axes(d):
    cue,=d['handoffs']
    prop=next(p for p in d['props'] if p['id']==cue['prop'])
    socket=next(s for s in prop['sockets'] if s['id']==cue['giverPalmSocket'])
    assert not prop['physics']['enabled'] and not prop['bake']['poses']
    angles=vec(prop['rotation'])[[2,0,1]]
    n=unit(Rotation.from_euler('zxy',angles,degrees=True).apply(vec(socket['forward'])/vec(prop['scale'])))
    up=np.array([0.,1.,0.])
    if abs(np.dot(n,up))>.95:up=np.array([1.,0.,0.])
    a=unit(up-n*np.dot(n,up))
    return a,np.cross(a,n)

def grid(d):
    cue,=d['handoffs']
    t=cue['frame']
    ticks=list(range(t-2,t+3))+[cue['carryEnd']-2,cue['carryEnd']-1]
    candidates=[dict(tag='raw',keys=[],ticks=ticks)]
    a,b=axes(d)
    for angle in [15,30,45]:
        for phi in range(0,360,45):
            axis=math.cos(math.radians(phi))*a+math.sin(math.radians(phi))*b
            candidates.append(dict(tag=f'turn_{angle}_{phi}',keys=[],balance=True,axis=point(axis),angle=angle,ticks=ticks))
    return candidates
def deg(a,b):
    x,y=[unit(np.array([w[k] for k in 'xyzw'])) for w in (a,b)]
    return math.degrees(4*math.asin(min(np.linalg.norm(x-y),np.linalg.norm(x+y))*.5))
def mm(a,b):return 1000*np.linalg.norm(vec(a)-vec(b))
def samples(path):
    groups={}
    for line in path.read_text('utf-8-sig').splitlines():
        r=json.loads(line)
        groups.setdefault(r['tag'],{})[r['row']['tick']]=r
    return groups
def metrics(d,group,base):
    cue,=d['handoffs']
    t=cue['frame']
    final=cue['carryEnd']-1
    owner=lambda row:next(h for h in row['row']['hands'] if h['actor']==cue['giver'] and h['hand']==cue['giverHand'])
    region=[k for k in sorted(group) if t-2<=k<=t+2]
    turn=lambda attr:max(deg(owner(group[k])[attr],owner(group[k-1])[attr]) for k in region[1:])
    peak=max(owner(group[k])['bend'] for k in region)
    step=max(mm(group[k]['arm']['elbow'],group[k-1]['arm']['elbow']) for k in region[1:])
    releaseShift=max(mm(group[k]['row']['position'],base[k]['row']['position']) for k in [final-1,final])
    releaseAngle=max(deg(group[k]['row']['rotation'],base[k]['row']['rotation']) for k in [final-1,final])
    return dict(bend=owner(group[t])['bend'],peak=peak,relative=turn('relative'),world=turn('rotation'),
        elbow=step,releaseMm=releaseShift,releaseDeg=releaseAngle,shift=mm(group[t]['row']['position'],base[t]['row']['position']))
def scores(out,k,d):
    rows=samples(out/(k+'.steps.jsonl'))
    return {key:metrics(d,values,rows['raw']) for key,values in rows.items() if len(values)==len(rows['raw'])}
def report(out):
    for k,d in originals().items():
        if not (out/(k+'.steps.jsonl')).is_file():continue
        records=scores(out,k,d)
        print(k,*next(iter(records.values())).keys())
        for key,line in sorted(records.items(),key=lambda x:x[1]['peak'])[:10]:
            print(key,*[round(float(z),4) for z in line.values()])
if __name__=='__main__':
    if len(sys.argv)>1:report(local(sys.argv[1]))
    else:
        plans={i:grid(d) for i,d in originals().items()}
        report(run(engine(),plans,'turn'))
