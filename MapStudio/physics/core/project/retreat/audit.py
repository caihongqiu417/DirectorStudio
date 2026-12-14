"""Compare native world/relative rotations and all final triangle bytes against approved copies."""
from solver import *
from compression import zstd
import struct
def number(f):return struct.unpack('<i',f.read(4))[0]
def group(f):
    h=hashlib.sha256()
    def u():
        b=f.read(4)
        h.update(b)
        return struct.unpack('<i',b)[0]
    for _ in range(u()):
        h.update(f.read(u()))
        h.update(f.read(u()*36))
    return h.digest()
def frame(f,t):
    assert number(f)==t
    return [group(f) for _ in range(5)]
def changed(mesh,prev,k,idx,otherHand,length):
    with zstd.open(mesh/(k+'.bin.zst'),'rb') as a,zstd.open(prev/(k+'.bin.zst'),'rb') as b:
        result,otherChanges=[],[]
        for t in range(length):
            x,y=frame(a,t),frame(b,t)
            assert all(x[j]==y[j] for j in range(len(x)) if j not in (idx,otherHand)),('giver or prop mesh changed',t)
            if x[idx]!=y[idx]:result.append(t)
            if x[otherHand]!=y[otherHand]:otherChanges.append(t)
        assert not a.read(1) and not b.read(1)
        return result,otherChanges
def unaffected(a,b,idx,otherHand):
    def other(x):return [s for j,s in enumerate(x) if j not in (idx,otherHand)]
    def retain(state):
        keep={key:value for key,value in state.items() if key not in ('take','geometry','row','pads','elbows','shoulders')}
        keep['row']={**state['row'],'hands':other(state['row']['hands'])}
        for key in ('pads','elbows','shoulders'):keep[key]=other(state[key])
        return keep
    return retain(a)==retain(b)
def dist(a,b):return float(1000*norm(xyz(a)-xyz(b)))
def turn(a,b):
    q=Rotation.from_quat([[p[k] for k in 'xyzw'] for p in (a,b)])
    return float(angle(q[0],q[1]))
def columns(b,p,s):
    rows=[]
    for i,(h,last,gap) in enumerate(zip(b['row']['hands'],p['row']['hands'],s['hands'],strict=True)):
        rows.append(dict(actor=h['actor'],side=h['hand'],bend=h['bend'],wristStepMm=dist(h['wrist'],last['wrist']),
            relative=turn(h['relative'],last['relative']),world=turn(h['rotation'],last['rotation']),
            elbowStepMm=dist(b['elbows'][i],p['elbows'][i]),skinMm=gap['skinMm'],padMm=gap['padMm']))
    return rows
def verify(out,k,info):
    source,prior,d=baseline(k)
    previous=HANDLE/prior['mesh']
    mesh=local(info['meshes'][k])
    copy=local(info['copy'])
    plan=read(copy/'report.json')[k]
    run=read(mesh/'run.json')
    assert run['nullGfx'] and run['mode']=='mesh' and 'READBACK_COMPLETE' in (mesh/'player.log').read_text('utf8')
    assert read(mesh/'input.json')['jobs'][-1]['surfaces']
    item=run['inputs'][k]
    assert plan['source']==prior['copy']==item['source']==sha(source)
    assert plan['copy']==item['copy']==sha(mesh/(k+'.directorpack'))==sha(copy/(k+'.directorpack'))
    assert sha(mesh/(k+'.states.json'))==item['states']
    for path,digest in [(mesh,item['vertices']),(previous,read(previous/'run.json')['sources'][k]['vertices'])]:
        with zstd.open(path/(k+'.bin.zst'),'rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==digest
    old=read(previous/(k+'.states.json'))['states']
    new=read(mesh/(k+'.states.json'))['states']
    intervals=read(mesh/(k+'.sweep.json'))
    gaps=read(mesh/(k+'.distance.json'))
    cue,=d['handoffs']
    idx=actor(cue,old[0]['row'])
    otherHand=next(j for j,h in enumerate(old[0]['row']['hands']) if j!=idx and h['actor']==cue['receiver'])
    n=d['duration']
    assert len(new)==len(old)==len(gaps)==len(intervals)+1==n
    assert all(a['tick']==t for t,a in enumerate(intervals))
    flags=[s['tick'] for s in intervals if s['rows']]
    modified,secondary=changed(mesh,previous,k,idx,otherHand,n)
    assert set(secondary).issubset(modified)
    assert modified and min(modified)>cue['frame'] and max(modified)<cue['carryEnd']-1
    sampled=read(local(plan['scan'])/'scores.json')[k][plan['tag']]
    result=[]
    for t,(a,b,stat,history) in enumerate(zip(old,new,gaps,prior['rows'],strict=True)):
        assert t==a['row']['tick']==b['row']['tick']==stat['tick']==history['tick']
        assert unaffected(a,b,idx,otherHand),('unrelated change',t)
        otherA=a['row']['hands'][otherHand]
        otherB=b['row']['hands'][otherHand]
        if t not in modified:assert a==b,('unexpected pose',t)
        after=columns(b,new[max(0,t-1)],stat)
        if cue['frame']<=t<cue['carryEnd']:
            pred=sampled[t-cue['frame']]
            # The trial starts exactly at the exchange. Angular steps there
            # require its previous frame, available only in the full replay.
            labels=('bend',) if t==cue['frame'] else ('bend','world','relative')
            for f in labels:assert abs(pred[f]-after[idx][f])<.001,(t,f,pred[f],after[idx][f])
        result.append(dict(tick=t,ordinary=history['before'],before=history['after'],after=after,
            otherWristShiftMm=dist(otherA['wrist'],otherB['wrist']),otherWristTurnDeg=turn(otherA['rotation'],otherB['rotation']),
            receiverWristShiftMm=dist(a['row']['hands'][idx]['wrist'],b['row']['hands'][idx]['wrist']),
            receiverShoulderShiftMm=dist(a['shoulders'][idx],b['shoulders'][idx]),heightMm=stat['lowestY']*1000))
    focus=plan['subset']
    assert focus==list(range(plan['peak']-1,plan['peak']+2))
    target=all(result[t]['after'][idx][f]<=result[t]['ordinary'][idx][f] for t in focus for f in ('bend','relative','world'))
    assert target
    summary=dict(source=plan['source'],copy=plan['copy'],ordinary=plan['guide'],tag=plan['tag'],mesh=mesh.name,
        sample=plan['scan'],selected=copy.name,fps=d['fps'],frames=n,intervals=n-1,flags=flags,clear=not flags,
        rewind=True,giverAndPropExact=True,focusPassed=target,subset=focus,receiverIndex=idx,changed=modified,
        otherReceiverHandChanged=secondary,maxOtherWristShiftMm=max(r['otherWristShiftMm'] for r in result),
        maxOtherWristTurnDeg=max(r['otherWristTurnDeg'] for r in result),
        states=item['states'],vertices=item['vertices'],sweep=sha(mesh/(k+'.sweep.json')))
    write(out/(k+'.json'),dict(**summary,rows=result))
    print(k,mesh.name,'valid',not flags,'changes',modified,flush=True)
    return summary
def failures(out,scan):
    data={}
    for k,values in read(scan/'scores.json').items():
        peak=max(((r['relative'],tag,r['tick']) for tag,rows in values.items() for r in rows))
        _,tag,tick=peak
        test=next(t for t in read(scan/(k+'.plan.json'))['trials'] if t['tag']==tag)
        data[k]=dict(scan=scan.name,tag=tag,tick=tick,controls=test['other'],steps=values[tag],
           reason='接收者相对前臂的手腕转角突增，未导出，也未做网格放行。')
    write(out/'rejected.json',data)
if __name__=='__main__':
    job=read(local(sys.argv[1])/'report.json')
    out=fresh('audit')
    results={k:verify(out,k,job) for k in REFERENCE}
    failures(out,local(sys.argv[2]))
    write(out/'report.json',results)
