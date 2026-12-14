"""Compare original, missed and release take by archive hash and actual frame."""
from fit import *
import struct,subprocess
sys.path.insert(0,str(HERE.parents[2]/'grasp'))
from clearance import pairs,narrow,cKDTree

def part(stream):
    get=lambda:struct.unpack('<i',stream.read(4))[0]
    blocks=[]
    for n in range(get()):
        stream.seek(get(),1)
        blocks.append(np.frombuffer(stream.read(get()*36),'<f4').reshape(-1,3,3))
    return np.vstack(blocks).astype(float)

def nearest(hand,prop):
    limit=cKDTree(hand.reshape(-1,3)).query(prop.reshape(-1,3),workers=1)[0].min()+1e-8
    return 1000*float(np.sqrt(min(narrow(hand[i],prop[j])[0].min() for i,j in pairs(hand,prop,limit))))

def audit(work,out,i,tools):
    src,doc,cue,old,arm=inputs(i)
    planned=load(work/f'{i}.elbow.json')
    assert planned==prepare(i) and planned['copy']==sha(work/f'{i}.directorpack')
    original=BASE/f'player/surface-926t7nsc/{i}-author'
    missed=BASE/f'early/validation-06gibi7p/early{i}-before'
    assert sha(original.with_suffix('.directorpack'))==sha(BASE/f'review10/{i}-undo.directorpack')
    assert sha(missed.with_suffix('.directorpack'))==sha(BASE/f'copy-bJRbtJ/{i}.directorpack')
    raw=load(original.with_suffix('.json'))['forward']
    base=load(missed.with_suffix('.states.json'))['states']
    states=load(work/f'{i}.states.json')['states']
    ticks=planned['ticks']
    records=[]
    file=work/f'{i}.bin'
    stride=file.stat().st_size//len(ticks)
    repacked=out/f'{i}.window.bin'
    with file.open('rb') as f,repacked.open('xb') as g:
        for j,(t,s) in enumerate(zip(ticks,states,strict=True)):
            assert struct.unpack('<i',f.read(4))[0]==t==s['row']['tick']
            g.write(struct.pack('<i',j))
            g.write(f.read(stride-4))
            previous=states[j-1] if j else old[t-1]
            prior=old[t]
            row=s['row']
            keep=lambda r:{**r,'hands':[h for k,h in enumerate(r['hands']) if k!=arm]}
            assert keep(prior['row'])==keep(row)
            h=row['hands'][arm]
            ref=prior['row']['hands'][arm]
            assert abs(ref['bend']-s['fitted']['bend'])<.001
            def step(x,y):
                a,b=[r['row']['hands'][arm] for r in [x,y]]
                return dict(elbowMm=mm(x['elbows'][arm],y['elbows'][arm]),worldDeg=degrees(a['rotation'],b['rotation']),
                      relativeDeg=degrees(a['relative'],b['relative']))
            records.append(dict(tick=t,authorDeg=raw[t]['hands'][arm]['bend'],missedDeg=base[t]['row']['hands'][arm]['bend'],
                deliveredDeg=ref['bend'],preparedDeg=s['prepared']['bend'],alignedDeg=s['placed']['bend'],fittedDeg=s['fitted']['bend'],
                candidateDeg=h['bend'],before=step(old[t-1],prior),after=step(previous,s),
                wristDeltaMm=mm(h['wrist'],ref['wrist']),wristDeltaDeg=degrees(h['rotation'],ref['rotation']),
                elbowDeltaMm=mm(prior['elbows'][arm],s['elbows'][arm]),beforeSocketMm=prior['give'],socketMm=s['give']))
            if t in [r['tick'] for r in planned['requests']]:
                f.seek(stride*j+4)
                meshes=[part(f) for _ in range(5)]
                records[-1]['handGapMm']=nearest(meshes[arm],meshes[-1])
                assert f.tell()==stride*(j+1)
        assert not f.read(1)
    data=subprocess.check_output(['dotnet',tools/'Program.dll',repacked,str(len(ticks))],cwd=out)
    intervals=[json.loads(row) for row in data.splitlines()]
    assert len(intervals)==len(ticks)-1
    for r in intervals:r['tick']=ticks[r['tick']]
    write(out/f'{i}.json',dict(copy=sha(src),source=work.name,plan=planned,records=records,intervals=intervals))
    print(i,'flags',sum(len(r['rows']) for r in intervals),'max drift',max(r['wristDeltaMm'] for r in records),
        'gaps',[r['handGapMm'] for r in records if 'handGapMm' in r],flush=True)
    assert not any(r['rows'] for r in intervals)

if __name__=='__main__':
    work=(ROOT/sys.argv[1]).resolve(strict=True)
    assert work.parent==ROOT and load(work/'run.json')['rewindChecked']
    out=create('audit')
    tools=BASE/'gripcheck/surface-qwmolubf'
    for i in range(2):audit(work,out,i,tools)
