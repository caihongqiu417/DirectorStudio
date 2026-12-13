"""Four-hand release measurements. Coordinates in the private capture are Unity world metres."""
from sample import load,local,BASE,sys,write,create,document,sha
from summary import mm,degrees
import json,math,struct
import numpy as np

def integer(f):return struct.unpack('<i',f.read(4))[0]
def mesh(f):
    parts=[]
    for _ in range(integer(f)):
        f.seek(integer(f),1)
        parts.append(np.frombuffer(f.read(integer(f)*36),'<f4').reshape(-1,3,3))
    return np.vstack(parts)
def digits(path):
    with path.open('rb') as f:
        return [np.frombuffer(f.read(integer(f)),'u1') for _ in range(4)]
def frame(f,tick):
    assert integer(f)==tick
    return [mesh(f) for _ in range(5)]
def xyz(p):return np.array([p[k] for k in 'xyz'])
def vel(p,q,fps):return (xyz(q)-xyz(p))*fps
def norm(x):return float(np.linalg.norm(x))
def drift(x,y):return float(np.linalg.norm(x-y,axis=-1).max()*1000)
def capture(area,name):
    run=local(load(area/'run.json')['stage'])
    q=load(run/'run.json')
    assert q['nullGfx'] and q['rewindChecked']
    package=run/(name+'.directorpack')
    assert sha(package)==q['inputs'][name]
    return run,document(package),load(run/(name+'.states.json'))['states'],load(area/(name+'.json'))

def statistics(folder,name,reference=None):
    run,doc,states,surface=capture(folder,name)
    fps=doc['fps']
    cue,=doc['handoffs']
    release=cue['carryEnd']
    order=[h['actor']+'.'+h['hand'] for h in states[0]['row']['hands']]
    giving=order.index(cue['giver']+'.'+cue['giverHand'])
    flags=load(folder/(name+'.sweep.json'))
    assert len(states)==doc['duration']==len(surface)==len(flags)+1
    masks=digits(run/(name+'.digits.bin'))
    previous=None
    rows=[]
    ref=(reference/(name+'.bin')).open('rb') if reference else None
    worst=[0.]*5
    with (run/(name+'.bin')).open('rb') as file:
        for t,(record,geometry) in enumerate(zip(states,surface,strict=True)):
            actual=frame(file,t)
            if ref:
                expected=frame(ref,t)
                worst=[max(w,drift(x,y)) for x,y,w in zip(actual,expected,worst)]
            row=record['row']
            assert row['tick']==geometry['tick']==t
            old=states[max(t-1,0)]
            first=states[max(t-2,0)]
            speed=vel(old['row']['position'],row['position'],fps)
            prior=vel(first['row']['position'],old['row']['position'],fps)
            body=dict(speedMps=norm(speed),verticalMps=float(speed[1]),velocityChangeMps=norm(speed-prior),
                angularStepDeg=degrees(old['row']['rotation'],row['rotation']),lowestYmm=geometry['lowestY']*1000)
            hands=[]
            for j,h in enumerate(row['hands']):
                u,v=old['row']['hands'][j],first['row']['hands'][j]
                now=vel(u['palm'],h['palm'],fps)
                last=vel(v['palm'],u['palm'],fps)
                difference=np.zeros(masks[j].shape) if previous is None else np.linalg.norm(actual[j]-previous[j],axis=-1).max(1)*1000
                skin=geometry['hands'][j]
                parts=sorted(skin['parts'],key=lambda p:p['digit'])
                finger=[p for p in parts if p['digit']>0]
                nearest=min(parts,key=lambda p:p['mm'])
                hands.append(dict(padMm=skin['padMm'],renderPadMm=skin['renderPadMm'],skinMm=skin['skinMm'],
                    part=nearest['material'],digit=nearest['digit'],fingerMm=min((p['mm'] for p in finger),default=None),
                    digitsMm={p['digit']:p['mm'] for p in finger},
                    fingerStepMm=float(difference[masks[j]>0].max(initial=0)),handStepMm=float(difference.max()),
                    padStepMm=mm(old['pads'][j]['point'],record['pads'][j]['point']),palmStepMm=mm(u['palm'],h['palm']),
                    wristStepMm=mm(u['wrist'],h['wrist']),palmMps=norm(now),velocityChangeMps=norm(now-last),
                    wristStepDeg=degrees(u['rotation'],h['rotation']),relativeStepDeg=degrees(u['relative'],h['relative']),
                    bendDeg=h['bend'],elbowStepMm=mm(old['elbows'][j],record['elbows'][j])))
            rows.append(dict(tick=t,owner=row['owner'],socketMm=record['give'],body=body,hands=hands))
            previous=actual
        assert not file.read(1)
    if ref:ref.close()
    def peak(field,a,b):
        index=max(range(a,b),key=lambda k:rows[k]['hands'][giving][field])
        return dict(tick=index,value=rows[index]['hands'][giving][field])
    hit=max(range(release+1,len(rows)),key=lambda t:rows[t]['body']['velocityChangeMps'])
    return dict(schema='cine/grip-check@1',copy=sha(run/(name+'.directorpack')),source=run.name,surface=folder.name,
        fps=fps,order=order,giving=giving,release=release,impactByVelocity=hit,
        maxHeldGap=peak('skinMm',cue['carryStart'],release),maxHeldBend=peak('bendDeg',cue['carryStart'],release),
        maxReleaseStep=peak('fingerStepMm',release,min(len(rows),release+round(.25*fps))),
        maxVelocityChange=peak('velocityChangeMps',release,len(rows)),referenceMaxVertexMm=worst if reference else None,
        flagged=[dict(tick=x['tick'],count=len(x['rows'])) for x in flags if x['rows']],rows=rows)

if __name__=='__main__':
    source,soft,reference,transition=map(local,sys.argv[1:])
    out=create('report')
    for name in ['0','1']:
        original=statistics(source,name)
        trial=statistics(soft,name,reference)
        tail=statistics(transition,name)
        assert trial['copy']==original['copy']==sha(BASE/'review09'/(name+'-avoid.directorpack'))
        assert not original['flagged'] and not trial['flagged'] and not tail['flagged']
        baseline=load(local(original['source'])/(name+'.states.json'))['states']
        revised=load(local(trial['source'])/(name+'.states.json'))['states']
        other=load(local(tail['source'])/(name+'.states.json'))['states']
        def outside_fingers(s):return {k:v for k,v in s.items() if k!='fingers'}
        assert all(outside_fingers(a)==outside_fingers(b) for a,b in zip(baseline,revised,strict=True))
        assert all(a['row']['position']==b['row']['position'] and a['row']['rotation']==b['row']['rotation'] and
            a['row']['owner']==b['row']['owner'] for a,b in zip(baseline,other,strict=True))
        tail['changed']=[i for i,(a,b) in enumerate(zip(baseline,other,strict=True)) if a!=b]
        for kind,data in [('source',original),('sdk',trial),('tail',tail)]:
            write(out/(name+'.'+kind+'.json'),data)
            print(name,kind,data['maxReleaseStep'],data['maxVelocityChange'],data['maxHeldGap'],data['referenceMaxVertexMm'],flush=True)
    write(out/'inputs.json',dict(source=source.name,sdk=soft.name,angleReference=reference.name,tail=transition.name))
