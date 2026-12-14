"""Recheck native captures, four hand pairs against the prop and all six hand pairs."""
from player import read,write,local,fresh,BASE,PLAYER,digest,sys,json,subprocess,time,hashlib
import numpy as np
import math,struct

def integer(f):return struct.unpack('<i',f.read(4))[0]

def read_frame(f,t,signature):
    begin=f.tell()
    assert integer(f)==t
    hands=[]
    for _ in range(5):
        blocks=[]
        for _ in range(integer(f)):
            f.seek(integer(f),1)
            blocks.append(np.frombuffer(f.read(integer(f)*36),'<f4').reshape(-1,3,3))
        hands.append(np.vstack(blocks))
    length=f.tell()-begin
    f.seek(begin)
    assert hashlib.sha256(f.read(length)).hexdigest()==signature
    return hands

def qdeg(a,b):
    def unit(q):
        v=np.array([q[k] for k in 'xyzw'])
        return v/np.linalg.norm(v)
    x,y=unit(a),unit(b)
    return math.degrees(4*math.asin(min(np.linalg.norm(x-y),np.linalg.norm(x+y))*.5))

def mm(a,b):return 1000*math.dist([a[k] for k in 'xyz'],[b[k] for k in 'xyz'])

def output(tools,out,app,*args):
    lines=subprocess.check_output(['dotnet',tools/(app+'.dll'),*args],cwd=out)
    return list(map(json.loads,lines.splitlines()))

def assess(root,out,label,idx,tools):
    stem=root/idx
    rows=read(stem.with_suffix('.states.json'))['states']
    t0=time.monotonic()
    intervals=output(tools,out,'Program',stem.with_suffix('.bin'),str(len(rows)))
    surfaces=output(tools,out,'Distance',stem)
    assert len(intervals)==len(rows)-1 and len(surfaces)==len(rows)
    write(out/(idx+'.'+label+'.sweep.json'),intervals)
    write(out/(idx+'.'+label+'.distance.json'),surfaces)
    assert all(d['tick']==t and not d['rows'] for t,d in enumerate(intervals))
    assert all(d['tick']==t and len(d['hands'])==4 for t,d in enumerate(surfaces))
    print(idx,label,'clean intervals',len(intervals),round(time.monotonic()-t0,2),'s',flush=True)
    return rows,surfaces

def hand_measure(state,previous,index,surface,mask,current,prior):
    hand=state['row']['hands'][index]
    old=previous['row']['hands'][index]
    steps=np.linalg.norm(current[mask]-prior[mask],axis=2)
    return dict(bendDeg=hand['bend'],wristDeg=qdeg(hand['rotation'],old['rotation']),
        relativeDeg=qdeg(hand['relative'],old['relative']),elbowStepMm=mm(state['elbows'][index],previous['elbows'][index]),
        fingerStepMm=float(steps.max())*1000,padMm=surface['padMm'],gapMm=surface['skinMm'])

def verify(before,both,undo,out,tools):
    runs=[read(p/'run.json') for p in [before,both,undo]]
    assert [r['mode'] for r in runs]==['before','both','undo']
    assert all(r['binding']==runs[0]['binding'] and r['nullGfx'] and r['rewindGeometry'] for r in runs)
    assert runs[0]['inputs']==runs[2]['inputs']
    tracks=local(runs[1]['tracks'])
    records=read(tracks/'report.json')
    landing=read(PLAYER/'report.json')
    report=[]
    for spec in landing:
        idx=str(spec['i'])
        for path,run in zip([before,both,undo],runs):
            entry=next(v for v in run['inputs'] if v['id']==idx)
            assert entry['copy']==digest(path/(idx+'.directorpack'))==spec['copy']
            assert entry['states']==digest(path/(idx+'.states.json'))
            assert entry['vertices']==digest(path/(idx+'.bin'))
        ref=records[idx]
        native=next(v for v in runs[0]['inputs'] if v['id']==idx)
        assert ref['states']==native['states'] and ref['vertices']==native['vertices']
        assert ref['source']==before.name and ref['copy']==spec['copy']
        assert ref['layer']==digest(tracks/(idx+'.layer.json'))
        assert ref['track']==digest(tracks/(idx+'.combined.json'))==digest(both/(idx+'.combined.json'))
        plan=read(tracks/(idx+'.layer.json'))
        frames=read(tracks/(idx+'.combined.json'))['frames']
        assert plan['copy']==spec['copy'] and len(frames)==plan['duration']==spec['frames']
        start,sa=assess(before,out,'before',idx,tools)
        result,sb=assess(both,out,'both',idx,tools)
        assert len(start)==len(result)==len(frames)
        hand=next(i for i,h in enumerate(start[0]['row']['hands']) if h['actor']==plan['actor'] and h['hand']==plan['side'])
        with (before/(idx+'.digits.bin')).open('rb') as f:
            digits=[np.frombuffer(f.read(integer(f)),dtype='u1') for _ in range(4)]
        assert digest(before/(idx+'.digits.bin'))==digest(both/(idx+'.digits.bin'))
        mask=digits[hand]>0
        changes=[]
        rows=[]
        with (before/(idx+'.bin')).open('rb') as f,(both/(idx+'.bin')).open('rb') as g:
            for t,(a,b,sample) in enumerate(zip(start,result,frames,strict=True)):
                assert t==a['row']['tick']==b['row']['tick']==sample['tick']
                old=read_frame(f,t,a['geometry'])
                new=read_frame(g,t,b['geometry'])
                if t==0:prev,other=old[hand],new[hand]
                for j in range(5):
                    if j!=hand:assert np.array_equal(old[j],new[j])
                keep=lambda row:{**row,'hands':[item for j,item in enumerate(row['hands']) if j!=hand]}
                assert keep(a['row'])==keep(b['row'])
                if sample['armActive']:
                    assert qdeg(b['arm']['forearmRotation'],sample['arm']['forearmRotation'])<.001
                    assert qdeg(b['arm']['shoulderRotation'],sample['arm']['shoulderRotation'])<.001
                    assert b['row']['hands'][hand]['bend']<a['row']['hands'][hand]['bend']
                else:assert a['arm']==b['arm']
                angle=0
                if sample['fingers']['active']:
                    for desired,actual in zip(sample['fingers']['joints'],b['fingers']['joints'],strict=True):
                        assert desired['id']==actual['id'] and desired['raw']==actual['raw']
                        angle=max(angle,qdeg(desired['rotation'],actual['rotation']))
                    assert angle<.001
                else:assert a['fingers']==b['fingers']
                if a['geometry']!=b['geometry']:changes.append(t)
                else:assert a==b
                rows.append(dict(tick=t,owner=b['row']['owner'],lowestYmm=sb[t]['lowestY']*1000,
                  wristDriftMm=mm(a['arm']['wrist'],b['arm']['wrist']),
                  wristRotationDriftDeg=qdeg(a['arm']['wristRotation'],b['arm']['wristRotation']),jointErrorDeg=angle,
                  elbowShiftMm=mm(a['arm']['elbow'],b['arm']['elbow']),
                  before=hand_measure(a,start[max(0,t-1)],hand,sa[t]['hands'][hand],mask,old[hand],prev),
                  both=hand_measure(b,result[max(0,t-1)],hand,sb[t]['hands'][hand],mask,new[hand],other)))
                prev,other=old[hand],new[hand]
            assert not f.read(1) and not g.read(1)
        assert changes==sorted(ref['arm']+ref['fingers'])
        impact=spec['atImpact']
        assert abs(rows[impact['tick']]['lowestYmm']-impact['gap'])<.001
        assert max(r['wristDriftMm'] for r in rows)<.001
        assert max(r['wristRotationDriftDeg'] for r in rows)<.001
        assert max(r['jointErrorDeg'] for r in rows)<.001
        firstFree=plan['lastHeld']+1
        period=rows[firstFree:firstFree+plan['fingers']['length']]
        assert max(r['both']['fingerStepMm'] for r in period)<max(r['before']['fingerStepMm'] for r in period)
        item=dict(i=spec['i'],copy=spec['copy'],track=ref['track'],layer=ref['layer'],changed=changes,fps=plan['fps'],
              frames=len(rows),intervals=len(rows)-1,rewindGeometry=True,undo=True,propAndOtherHandsExact=True,
              maxWristDriftMm=max(r['wristDriftMm'] for r in rows),maxJointErrorDeg=max(r['jointErrorDeg'] for r in rows),
              atImpact=impact,exchange=plan['exchange'],firstFree=firstFree)
        print(item,flush=True)
        write(out/(idx+'.json'),dict(**item,rows=rows))
        report.append(item)
    write(out/'report.json',dict(before=before.name,both=both.name,undo=undo.name,tracks=tracks.name,clips=report))

if __name__=='__main__':
    paths=[local(name) for name in sys.argv[1:]]
    verify(*paths,fresh('audit'),BASE/'gripcheck/surface-qwmolubf')
