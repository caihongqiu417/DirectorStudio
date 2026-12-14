"""Switch between independently approved takes in one isolated, guarded Player."""
from pathlib import Path
import os,sys,shutil,tempfile,json,math
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'bundle'))
import player
from player import HOME,read,sha,write,local
AREA=HOME/'ease'
for k in ('TEMP','TMP','MAP_DIST','DOTNET_CLI_HOME'):
    os.environ[k]=str(AREA)

# Each file has been independently captured and verified before this run.
TARGETS=[(HOME/'bundle/sample-OZt5dh',HOME/'bundle/run-v6nrhjx6'),
         (AREA/'prepare-uysVqV',AREA/'run-pgi4dkfi'),
         (AREA/'prepare-cRu2je',AREA/'run-8t2vrnvw')]

def reference(series,i):
    if series==0:
        base=HOME/'combined/both-2z1ihbh5'
        meta,=[x for x in read(base/'run.json')['inputs'] if str(x['id'])==i]
        expected=meta['vertices']
    else:
        base=TARGETS[series][1]
        audit=AREA/('audit-tyithp7s' if series==1 else 'audit-jgsyrg50')
        report=read(audit/'report.json')
        assert report['run']==base.name
        meta,=[x for x in report['clips'] if x['i']==i]
        expected=meta['geometry']
    mesh=base/(i+'.bin')
    assert sha(mesh)==expected
    return mesh

def fixtures():
    path=Path(tempfile.mkdtemp(prefix='sequence-',dir=AREA))
    jobs=[]
    for k,(series,pick) in enumerate([(0,0),(2,1),(1,0),(0,1),(2,0),(1,1)]):
        i=str(pick)
        source,proof=TARGETS[series]
        entry,=[v for v in read(source/'report.json') if str(v['i'])==i]
        assert sha(source/(i+'.directorpack'))==entry['linked']==sha(proof/(i+'.directorpack'))
        assert all(x.isalpha() for x in entry['invalid'])
        for suffix in ['.directorpack',*['-'+n+'.directorpack' for n in entry['invalid']]]:
            shutil.copyfile(source/(i+suffix),path/(str(k)+suffix))
        shutil.copyfile(proof/(i+'.plan.json'),path/(str(k)+'.plan.json'))
        geometry=reference(series,i)
        (path/(str(k)+'.reference')).write_text(str(geometry),'utf8')
        jobs.append(dict(entry,i=str(k),series=series,original=i))
    assert len({j['linked'] for j in jobs})==len(jobs)
    write(path/'report.json',jobs)
    return path,jobs

def verify(out):
    info=read(out/'run.json')
    assert info['nullGfx'] and info['sidecars']==0 and info['meta']['guard'] and info['meta']['deltas']
    folder=local(AREA,info['fixtures'])
    plans=read(folder/'report.json')
    assert read(folder/'adapter.json')==info['meta']
    assert (out/'player.log').read_text('utf8',errors='replace').count('REJECTED ')==info['rejected']
    assert info['rejected']==sum(len(x['invalid']) for x in plans)
    assert len(plans)==6 and len({p['linked'] for p in plans})==6
    rows=[]
    for row in plans:
        i=row['i']
        _,original=TARGETS[row['series']]
        ref=row['original']
        assert str(reference(row['series'],ref))==(out/(i+'.reference')).read_text('utf8')
        assert sha(out/(i+'.directorpack'))==sha(out/(i+'-copy.directorpack'))==row['linked']
        assert sha(original/(ref+'.directorpack'))==row['linked']
        values=read(out/(i+'.states.json'))['states']
        assert len(values)==52
        old=read(original/(ref+'.states.json'))['states']
        differences=0
        for a,b in zip(values,old,strict=True):
            differences+=a['geometry']!=b['geometry']
            assert dict(a,geometry=None)==dict(b,geometry=None)
        delta=[json.loads(s) for s in (out/(i+'.delta.jsonl')).read_text('utf8').splitlines()]
        assert len(delta)==len(values)
        for t,s in enumerate(delta):
            assert s['op']==i and s['tick']==t and min(s['triangles'])>0
            assert all(math.isfinite(d) and 0<=d<.001 for d in s['maximumMm'])
            assert s['maximumMm'][-1]==0
        peak=max(delta,key=lambda x:max(x['maximumMm']))
        history=read(out/(i+'.history.json'))['frames']
        assert len(history)==40
        assert history==read(out/(i+'-again.history.json'))['frames']==read(original/(ref+'.history.json'))['frames']
        rows.append(dict(i=i,linked=row['linked'],states=len(values),history=2*len(history),source=original.name,
            differentGeometry=differences,peakMm=max(peak['maximumMm']),tick=peak['tick']))
    data=dict(clips=rows,rejected=info['rejected'],seconds=info['seconds'],assembly=info['meta']['assembly'])
    if (out/'sequence.json').exists():assert read(out/'sequence.json')==data
    else:write(out/'sequence.json',data)
    print('sequential captures',len(rows),'rejected',info['rejected'],'seconds',info['seconds'])

def run():
    folder,jobs=fixtures()
    print(folder,flush=True)
    # Only the newly copied executable, generated caches and intermediate
    # sources are temporary. Keep all captures and the compilation receipt.
    with tempfile.TemporaryDirectory(prefix='session-',dir=AREA) as temp:
        player.AREA=Path(temp)
        host=player.build(local(player.COMBINED,'private-wapinqvd'),jobs,guarded=True,deltas=True)
        shutil.copyfile(host/'adapter.json',folder/'adapter.json')
        player.AREA=AREA
        verify(player.run(host,folder,folder))

if __name__=='__main__':
    if len(sys.argv)==2:verify(local(AREA,sys.argv[1]))
    else:run()
