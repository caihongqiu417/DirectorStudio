"""Validate opt-in finger easing against the exact native capture, including undo and reload."""
from pathlib import Path
from compression import zstd
import os,shutil,sys,tempfile
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent/'combined'),str(HERE.parent/'anglecapture')]
from inspect_take import BASE,read,write,integer,digest,assess,hand_measure,read_frame,np,qdeg
from verify import convert,DIGITS
AREA=BASE/'ease'
for key in ('TEMP','TMP','MAP_DIST','DOTNET_CLI_HOME'):
    os.environ[key]=str(AREA)

def local(parent,name):
    path=(parent/name).resolve(strict=True)
    if not path.is_dir() or path.parent!=parent:raise ValueError('Choose a direct subdirectory')
    return path

def uncompress(mesh,i,dest):
    with zstd.open(mesh/(i+'.bin.zst')) as source,dest.open('xb') as dst:
        shutil.copyfileobj(source,dst,1024*1024)
    job=read(mesh/'run.json')
    assert digest(dest)==(job.get('sources') or job['inputs'])[i]['vertices']

def audit(run,ref,prepared,out,spec,baseline):
    i=spec['i']
    assert spec['copy']==baseline['copy']==digest(ref/(i+'.directorpack'))
    assert spec['states']==baseline['states']==digest(ref/(i+'.states.json'))
    assert spec['track']==digest(prepared/(i+'.combined.json'))
    assert spec['linked']==digest(run/(i+'.directorpack'))==digest(run/(i+'-copy.directorpack'))
    clip=read(prepared/(i+'.combined.json'))
    assert clip['copy']==spec['copy'] and clip['actor']==spec['actor'] and clip['side']==spec['side']
    mesh=local(BASE/('retreat' if ref.parent.name=='retreat' else 'handle'),baseline['mesh'])
    assert digest(mesh/(i+'.states.json'))==spec['states']
    assert digest(mesh/(i+'.digits.bin'))==digest(run/(i+'.digits.bin'))
    assert digest(ref/(i+'.actors.json'))==baseline['actors']
    assert digest(ref/(i+'.world.json'))==baseline['world']
    template=read(ref/(i+'.actors.json'))['frames']
    native=read(ref/(i+'.states.json'))['states']
    original=read(ref/(i+'.world.json'))['frames']
    world=read(run/(i+'.world.json'))
    result=read(run/(i+'.states.json'))['states']
    count=len(native)
    assert count==len(result)==len(template)==len(world['frames'])==world['checkedReverse']==clip['duration']
    history=read(run/(i+'.history.json'))['frames']
    assert len(history)==40 and read(run/(i+'-again.history.json'))['frames']==history
    for row in history:
        value=(native if row['action'] in ('edit','redo') else result)[row['tick']]
        assert all(row[k]==value[k] for k in ('arm','fingers'))
    hand,=[n for n,h in enumerate(native[0]['row']['hands']) if h['actor']==clip['actor'] and h['hand']==clip['side']]
    with (run/(i+'.digits.bin')).open('rb') as f:
        mask=[np.frombuffer(f.read(integer(f)),dtype='u1') for _ in range(4)][hand]>0
        assert not f.read(1) and mask.any()
    surfaces=read(mesh/(i+'.distance.json'))
    _,distances=assess(run,out,'ease',i,BASE/'gripcheck/surface-qwmolubf')
    rows=[]
    changes=[]
    allowed={clip['side']+d+str(j) for d in DIGITS for j in (1,2,3)}
    with tempfile.TemporaryDirectory(dir=out) as temp:
        path=Path(temp)/(i+'.bin')
        uncompress(mesh,i,path)
        with path.open('rb') as f,(run/(i+'.bin')).open('rb') as g:
            for t,(a,b,frame,s) in enumerate(zip(native,result,world['frames'],clip['frames'],strict=True)):
                assert not s['armActive'] and t==s['tick']==a['row']['tick']==b['row']['tick']==frame['tick']
                assert all(a[k]==b[k] for k in a if k not in ('geometry','fingers'))
                old=read_frame(f,t,a['geometry'])
                new=read_frame(g,t,b['geometry'])
                assert all(np.array_equal(old[k],new[k]) for k in range(5) if k!=hand)
                actors,_=convert(frame,b,template[t]['actors'])
                actor,=[x for x in actors if x['id']==clip['actor']]
                side=clip['side']
                h=actor['hands'][side.lower()]
                error=0
                if s['fingers']['active']:
                    assert t>clip['lastHeld'] and a['geometry']!=b['geometry']
                    changes.append(t)
                    for u,v in zip(original[t]['actors'],frame['actors'],strict=True):
                        assert u['id']==v['id']
                        for p,q in zip(u['joints'],v['joints'],strict=True):
                            assert p==q or u['id']==clip['actor'] and p['name']==q['name'] and p['name'] in allowed
                    for desired,actual in zip(s['fingers']['joints'],b['fingers']['joints'],strict=True):
                        assert desired['id']==actual['id'] and desired['raw']==actual['raw']
                        error=max(error,qdeg(desired['rotation'],actual['rotation']))
                    assert error<.001
                else:
                    assert a==b and frame==original[t] and actors==template[t]['actors']
                if t==0:prev,other=old[hand],new[hand]
                rows.append(dict(tick=t,owner=b['row']['owner'],lowestYmm=distances[t]['lowestY']*1000,
                    elbow=actor['joints'][side+'Forearm'],wrist=h['wrist'],palm=h['palm'],rotation=h['rotation'],
                    points=[p for d in DIGITS for p in h['fingers'][d.lower()]],jointErrorDeg=error,
                    before=hand_measure(a,native[max(0,t-1)],hand,surfaces[t]['hands'][hand],mask,old[hand],prev),
                    both=hand_measure(b,result[max(0,t-1)],hand,distances[t]['hands'][hand],mask,new[hand],other)))
                prev,other=old[hand],new[hand]
            assert not f.read(1) and not g.read(1)
    assert changes and changes[0]==clip['lastHeld']+1
    # Include the join back to the unmodified authored performance.
    span=rows[changes[0]:changes[-1]+2]
    peaks=[max(r[k]['fingerStepMm'] for r in span) for k in ('before','both')]
    assert peaks[1]<peaks[0]
    item=dict(i=i,copy=spec['copy'],track=spec['track'],linked=spec['linked'],changed=changes,
        frames=count,intervals=count-1,history=2*len(history),reverse=world['checkedReverse'],fps=clip['fps'],
        propAndOtherHandsExact=True,maxJointErrorDeg=max(r['jointErrorDeg'] for r in rows),
        exchange=clip['exchange'],firstFree=changes[0],peaksMm=peaks,mesh=mesh.name,hand=hand,series=mesh.parent.name,
        geometry=digest(run/(i+'.bin')),states=digest(run/(i+'.states.json')))
    write(out/(i+'.json'),dict(**item,rows=rows))
    print(i,changes,peaks,flush=True)
    return item

def main(run,ref):
    info=read(run/'run.json')
    assert info['nullGfx'] and info['sidecars']==0 and info['meta']['world']
    prepared=local(AREA,info['fixtures'])
    specs=read(prepared/'report.json')
    assert (run/'player.log').read_text('utf8').count('WORLD_REVERSE_OK ')==len(specs)
    assert info['rejected']==3*len(specs)
    sources=read(ref/'verified.json')
    assert len(specs)==len(sources)
    out=Path(tempfile.mkdtemp(dir=AREA,prefix='audit-'))
    print(out,flush=True)
    clips=[audit(run,ref,prepared,out,s,next(x for x in sources if x['label']==s['i'])) for s in specs]
    write(out/'report.json',dict(run=run.name,reference=ref.name,prepared=prepared.name,clips=clips))

if __name__=='__main__':
    parent='retreat' if sys.argv[2].startswith('world-') else 'anglecapture'
    main(local(AREA,sys.argv[1]),local(BASE/parent,sys.argv[2]))
