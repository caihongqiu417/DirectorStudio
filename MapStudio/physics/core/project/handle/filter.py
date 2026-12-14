"""Use native row transforms with previous wrist-local meshes only to reject risky trials.
All final decisions require a new skin capture, never a rigidly moved hand."""
from balance import *
from scipy.spatial import cKDTree
import struct
BASE=ROOT/'combined/before-t3g6pvkq'
def integer(stream):return struct.unpack('<i',stream.read(4))[0]
def mesh(stream,keep):
    parts=[]
    for _ in range(integer(stream)):
        stream.seek(integer(stream),1)
        size=integer(stream)*36
        if keep:parts.append(np.frombuffer(stream.read(size),'<f4').reshape(-1,3))
        else:stream.seek(size,1)
    if not keep:return None
    v=np.concatenate(parts)
    return v[np.unique(v.view('|V12').ravel(),return_index=True)[1]].astype(np.float64)
def world(h):
    pos=vec(h.get('wrist',h.get('position')))
    mat=Rotation.from_quat([h['rotation'][k] for k in 'xyzw']).as_matrix()
    return pos,mat
def move(local,h):
    p,m=world(h)
    return local@m.T+p
def moved_distance(points,other):
    lo,hi=points.min(0)-.025,points.max(0)+.025
    b=other[((other>=lo)&(other<=hi)).all(1)]
    if not len(b):return 25.
    lo,hi=b.min(0)-.025,b.max(0)+.025
    a=points[((points>=lo)&(points<=hi)).all(1)]
    if not len(a):return 25.
    return min(25.,1000*cKDTree(a).query(b,distance_upper_bound=.025)[0].min())
def check(out,k,d):
    groups=samples(out/(k+'.steps.jsonl'))
    records={key:[] for key in groups}
    cue,=d['handoffs']
    h=lambda r,role:next(i for i,item in enumerate(r['hands']) if item['actor']==cue[role] and item['hand']==cue[role+'Hand'])
    raw=read(BASE/(k+'.states.json'))['states']
    a=h(raw[0]['row'],'giver')
    b=h(raw[0]['row'],'receiver')
    assert digest(BASE/(k+'.directorpack'))==digest(out/(k+'.directorpack'))
    with (BASE/(k+'.bin')).open('rb') as f:
        for t,state in enumerate(raw):
            assert integer(f)==t
            active=t in groups['raw']
            data=[mesh(f,active and j in [a,b,4]) for j in range(5)]
            if not active:continue
            def frame(row):return row['hands'][a],row['hands'][b],row
            basis=[]
            for j,object in zip([a,b,4],frame(state['row'])):
                pos,mat=world(object)
                basis.append((data[j]-pos)@mat)
            for key,g in groups.items():
                one,two,prop=[move(loc,val) for loc,val in zip(basis,frame(g[t]['row']))]
                x=moved_distance(two,one)
                y=moved_distance(two,prop)
                records[key].append(dict(tick=t,hands=x,toProp=y))
    return records
def screen(inputs):
    dest=fresh('screen')
    for k,d in originals().items():
        r=check(inputs,k,d)
        ranked=read(inputs/'scores.json')[k]
        for key in ranked:
            s=r[key]
            print(k,key,round(ranked[key]['bend'],1),*[round(float(min(x[j] for x in s)),1) for j in ['hands','toProp']],flush=True)
        write(dest/(k+'.json'),r)
    write(dest/'report.json',dict(scan=inputs.name))
if __name__=='__main__':screen(local(sys.argv[1]))
