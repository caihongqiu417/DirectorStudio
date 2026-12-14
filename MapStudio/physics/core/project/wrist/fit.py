from run_wrist import *
import zipfile
import numpy as np
from summary import degrees,mm

def xyz(v):return np.array([v[k] for k in 'xyz'])
def norm(v):return np.linalg.norm(v)
def unit(v):return v/norm(v)
def angle(v,w):return float(np.degrees(np.arccos(np.clip(unit(v)@unit(w),-1,1))))

def suggest(rows,arm,exchange,fps):
    # Detect a brief excursion of the elbow with a nearly stationary wrist.
    def joint(n):
        s=rows[n]
        h=s['row']['hands'][arm]
        return xyz(s['shoulders'][arm]),xyz(s['elbows'][arm]),xyz(h['wrist']),xyz(h['palm'])
    jumps=[]
    for t in range(1,len(rows)):
        a,e,w,d=joint(t)
        _,b,c,_=joint(t-1)
        reach=norm(a-e)+norm(w-e)
        if norm(e-b)>.125*reach and norm(w-c)<.04*reach:jumps.append(t)
    events=[(a,b) for a,b in zip(jumps,jumps[1:]) if a<=exchange<b and b-a<=.2*fps]
    if len(events)!=1:raise ValueError('No isolated elbow excursion around exchange')
    lo,hi=events[0]
    start=joint(lo-1)[1]
    stop=joint(hi)[1]
    requests=[]
    for t in range(lo,hi):
        a,e,w,d=joint(t)
        u=unit(w-a)
        center=a+u*((e-a)@u)
        prog=(t-lo+1)/(hi-lo+1)
        toward=start*(1-prog)+stop*prog-center
        pole=unit(toward-u*(toward@u))
        target=center+norm(e-center)*pole
        if angle(w-target,d-w)>=angle(w-e,d-w):raise ValueError('No improvement')
        requests.append(dict(tick=t,elbow=dict(zip('xyz',target.tolist())),minBend=abs(angle(u,w-e)-angle(u,d-w))))
    return requests

def inputs(i):
    source=BASE/f'review10/{i}-avoid.directorpack'
    root=BASE/'gripcheck/read-24sxu7cz'
    assert sha(source)==sha(root/f'{i}.directorpack')
    with zipfile.ZipFile(source) as f:doc=json.loads(f.read('project.director'))
    cue,=doc['handoffs']
    rows=load(root/f'{i}.states.json')['states']
    arm=next(n for n,h in enumerate(rows[0]['row']['hands']) if (h['actor'],h['hand'])==(cue['giver'],cue['giverHand']))
    return source,doc,cue,rows,arm

def prepare(i):
    source,doc,cue,rows,arm=inputs(i)
    changes=suggest(rows,arm,cue['frame'],doc['fps'])
    lo,hi=changes[0]['tick'],changes[-1]['tick']
    return dict(copy=sha(source),arm=arm,actor=cue['giver'],side=cue['giverHand'],fps=doc['fps'],requests=changes,
       ticks=list(range(max(0,lo-3),min(doc['duration'],hi+4))))

if __name__=='__main__':
    work=(ROOT/sys.argv[1]).resolve(strict=True)
    assert work.parent==ROOT
    run(work,[prepare(i) for i in range(2)])
