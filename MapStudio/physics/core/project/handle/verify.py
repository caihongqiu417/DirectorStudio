"""Recheck package identity, reported angles, landing equality and sweep findings."""
from balance import *
from compact import open_stream
from collections import Counter

def state_rows(source,k):
    f=source/(k+'.states.json')
    return read(f)['states']
def check_pair(mesh,copies,k):
    base=ROOT/'combined/before-t3g6pvkq'
    old=state_rows(base,k)
    new=state_rows(mesh,k)
    candidate=read(copies/'report.json')[k]
    meta=read(mesh/'run.json')['sources'][k]
    ref=next(v for v in read(base/'run.json')['inputs'] if v['id']==k)
    assert ref['states']==digest(base/(k+'.states.json'))
    assert candidate['source']==ref['copy']==digest(SOURCE/(k+'-landing.directorpack'))
    assert candidate['copy']==meta['copy']==digest(copies/(k+'.directorpack'))==digest(mesh/(k+'.directorpack'))
    assert meta['states']==digest(mesh/(k+'.states.json'))
    with open_stream(mesh/(k+'.bin')) as f:assert hashlib.file_digest(f,'sha256').hexdigest()==meta['vertices']
    d=doc(mesh/(k+'.directorpack'))
    cue,=d['handoffs']
    t=cue['frame']
    free=cue['carryEnd']
    assert old[free:]==new[free:] and len(old)==len(new)==d['duration']
    oldDistance=read(ROOT/'combined/audit-jzi488tp'/(k+'.before.distance.json'))
    newDistance=read(mesh/(k+'.distance.json'))
    with open_stream(mesh/(k+'.sweep.json')) as f:sweep=json.load(f)
    flags=[]
    assert len(sweep)==len(old)-1
    for segment in sweep:
        if not segment['rows']:continue
        totals=Counter((x['a'],x['b']) for x in segment['rows'])
        flags.append(dict(tick=segment['tick'],events=[dict(a=a,b=b,count=n) for (a,b),n in totals.items()],
            before=sum(x['start']==1 for x in segment['rows']),between=sum(x['between']==1 for x in segment['rows']),
            unresolved=sum(min(x['start'],x['between'],x['end'])<0 for x in segment['rows'])))
    assert all(old[j]['row']['owner']==new[j]['row']['owner'] for j in range(len(old)))
    pairs=[]
    def columns(state,previous,distance):
        hands=[]
        for j,h in enumerate(state['row']['hands']):
            last=previous['row']['hands'][j]
            m=distance['hands'][j]
            hands.append(dict(actor=h['actor'],side=h['hand'],bend=h['bend'],wristStepMm=mm(h['wrist'],last['wrist']),
                relative=deg(h['relative'],last['relative']),world=deg(h['rotation'],last['rotation']),
                elbowStepMm=mm(state['elbows'][j],previous['elbows'][j]),padMm=m['padMm'],skinMm=m['skinMm']))
        return hands
    for tick,(a,b) in enumerate(zip(old,new,strict=True)):
        prev=max(tick-1,0)
        assert a['row']['tick']==b['row']['tick']==tick
        pairs.append(dict(tick=tick,shift=mm(a['row']['position'],b['row']['position']),
          turn=deg(a['row']['rotation'],b['row']['rotation']),heightMm=newDistance[tick]['lowestY']*1000,
          before=columns(a,old[prev],oldDistance[tick]),after=columns(b,new[prev],newDistance[tick])))
    pos=next(j for j,h in enumerate(pairs[t]['after']) if h['actor']==cue['giver'] and h['side']==cue['giverHand'])
    assert abs(pairs[t]['after'][pos]['bend']-candidate['score']['bend'])<.001
    assert pairs[free-1]['shift']<.001 and pairs[free-1]['turn']<.001
    result=dict(source=ref['copy'],copy=meta['copy'],tag=candidate['tag'],mesh=mesh.name,copies=copies.name,
        fps=d['fps'],exchange=t,firstFree=free,geometryAfterReleaseExact=True,intervals=len(sweep),
        flags=flags,clear=not flags,rows=pairs)
    print(k,mesh.name,'clear',not flags,'affected',[x['tick'] for x in flags],
          'bend',pairs[t]['after'][pos]['bend'],'held',pairs[free-1]['shift'],pairs[free-1]['turn'],flush=True)
    return result
def verify(mesh,copies):
    root=fresh('audit')
    results={}
    for k in read(copies/'report.json'):
        r=check_pair(mesh,copies,k)
        write(root/(k+'.json'),r)
        results[k]={key:val for key,val in r.items() if key!='rows'}
    write(root/'report.json',results)
if __name__=='__main__':verify(local(sys.argv[1]),local(sys.argv[2]))
