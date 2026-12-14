"""Read new works in the disposable CPU host and test edit history and resave."""
from pathlib import Path
import sys,shutil,gzip
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from exchangehost.capture import play,BASE,sha,read,write,local,require,document,Frame
AREA=BASE/'castinput'

def prepare(job,fixtures,replay):
    rows=read(fixtures/'selection.json')
    jobs=[]
    for i,record in enumerate(rows):
        pack=fixtures/f'{i}.directorpack'
        require(sha(pack)==record['copy'],'Source changed')
        doc=document(pack)
        cue,=doc['handoffs']
        require(not cue.get('holdTrack') and not cue.get('missOnPurpose'),'Expected ordinary handover')
        dest=job/(str(i)+'-input.directorpack')
        shutil.copyfile(pack,dest)
        write(job/f'{i}.plan.json',dict(trials=[dict(actor=cue['giver'],side=cue['giverHand'],
              ticks=list(range(doc['duration'])),tag='review')]))
        jobs.append(dict(file=str(dest),label=str(i),single=True,surfaces=True))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'selection.json')))

def verify(job):
    log=(job/'player.log').read_text('utf8',errors='replace')
    before=read(job/'selection.json')
    manifest=local(AREA,before['build'])/'selection.json'
    require(sha(manifest)==before['manifest'],'Selection changed')
    rows=read(manifest)
    require(log.count('CAST_EDIT_REOPEN ')==len(rows) and 'READBACK_COMPLETE' in log and 'NullGfxDevice' in log,
            'Incomplete history')
    build=read(job/'build.json')
    require(sha(job/'prior.dll')==build['originalAssembly'] and sha(job/'Assembly-CSharp.dll')==build['assembly']
        and sha(job/'sources/HistoryProbe.cs')==build['probe'] and
        (job/'sources/HistoryProbe.cs').read_text('utf8')==(HERE/'HistoryProbe.cs').read_text('utf8'),'Probe changed')
    receipt=[]
    for i,record in enumerate(rows):
        source=job/f'{i}-input.directorpack'
        saved=job/f'{i}-saved.directorpack'
        require(sha(source)==record['copy'] and sha(manifest.parent/f'{i}.directorpack')==record['copy'],'Source mismatch')
        start=document(source)
        doc=document(saved)
        cue,=doc['handoffs']
        timing=record['timing']
        require(all(doc[k]==start[k] for k in ('duration','fps','title')) and
            [(a['id'],a['asset']) for a in doc['actors']]==[(a['id'],a['asset']) for a in start['actors']] and
            all(cue[k]==start['handoffs'][0][k] for k in ['giver','giverHand','receiver','receiverHand','frame',
                'carryStart','carryEnd','prop']),'Reopened a different work')
        rejection=job/f'{i}.rejected.txt'
        require(not rejection.exists(),rejection.read_text('utf8') if rejection.exists() else '')
        copy=job/f'{i}.directorpack'
        if not copy.exists():shutil.copyfile(saved,copy)
        require(sha(saved)==sha(copy),'Saved copy changed')
        states=read(job/f'{i}.states.json')['states']
        world=read(job/f'{i}.world.json')
        require(world['checkedReverse']==len(states)==doc['duration']==len(world['frames']),'Missing reverse replay')
        with gzip.open(job/f'{i}.mesh.gz','rb') as stream:
            for t,s in enumerate(states):
                require(s['row']['tick']==t==world['frames'][t]['tick'] and len(s['pads'])==4,'Wrong time')
                require(s['geometry']==Frame(stream,t).sha,'Mesh changed')
            require(stream.read(1)==b'','Extra frame')
        hands=[j for j in range(4) if all(s['pads'][j]['calibrated'] for s in states)]
        print(i,doc['duration'],timing,hands,sorted(set(s['row']['owner'] for s in states)),flush=True)
        receipt.append(dict(copy=sha(copy),frame=cue['frame'],duration=doc['duration'],fps=doc['fps'],
            files={k:sha(job/f'{i}.{k}') for k in ['states.json','world.json','mesh.gz','digits.bin']}))
    if (job/'receipt.json').exists():require(read(job/'receipt.json')==receipt,'Changed receipts')
    else:write(job/'receipt.json',receipt)

def run(build,host):
    require(shutil.disk_usage(AREA).free>800_000_000,'Low disk space')
    old=play.HERE,play.AREA,play.prepare
    try:
        play.HERE,play.AREA,play.prepare=HERE,AREA,prepare
        job=play.run(build,host,'history-cast')
    finally:
        play.HERE,play.AREA,play.prepare=old
    verify(job)

if __name__=='__main__':
    if sys.argv[1]=='verify':verify(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
