"""Obtain both complete positive controls, including actual four-hand surfaces."""
from pathlib import Path
import gzip,shutil,sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'holdtrack'))
import play
from play import BASE,sha,read,write,local,require,document,SUCCESS
sys.path.insert(0,str(HERE.parent/'holdmeasure'))
from measure import Frame
AREA=BASE/'exchangehost'


def prepare(job,fixtures,replay):
    jobs=[]
    for i,expected in enumerate(SUCCESS):
        source=BASE/'git07'/f'{i}-undo.directorpack'
        require(sha(source)==expected,'Wrong control')
        file=job/f'{i}.directorpack'
        shutil.copyfile(source,file)
        doc=document(source)
        cue,=doc['handoffs']
        require(not cue.get('missOnPurpose') and not cue.get('holdTrack'),'Expected handover')
        write(job/f'{i}.plan.json',dict(trials=[dict(actor=cue['giver'],side=cue['giverHand'],
              ticks=list(range(doc['duration'])),tag='review')]))
        jobs.append(dict(file=str(file),label=str(i),single=True,surfaces=True))
    write(job/'input.json',dict(jobs=jobs))


def verify(job):
    log=(job/'player.log').read_text('utf8',errors='replace')
    require(log.count('WORLD_REVERSE_OK')==len(SUCCESS) and 'READBACK_COMPLETE' in log and 'NullGfxDevice' in log,'Incomplete replay')
    build=read(job/'build.json')
    require(sha(job/'prior.dll')==build['originalAssembly'] and sha(job/'Assembly-CSharp.dll')==build['assembly']
        and sha(job/'sources/HistoryProbe.cs')==build['probe'] and
        (job/'sources/HistoryProbe.cs').read_text('utf8')==(HERE/'HistoryProbe.cs').read_text('utf8'),'Probe changed')
    result=[]
    for i,expected in enumerate(SUCCESS):
        file=job/f'{i}.directorpack'
        require(sha(file)==sha(BASE/'git07'/f'{i}-undo.directorpack')==expected,'Control changed')
        doc=document(file)
        cue,=doc['handoffs']
        states=read(job/f'{i}.states.json')['states']
        world=read(job/f'{i}.world.json')
        require(world['checkedReverse']==len(states)==doc['duration']==len(world['frames']),'Frame count')
        with gzip.open(job/f'{i}.mesh.gz','rb') as stream:
            for t,state in enumerate(states):
                require(state['row']['tick']==t==world['frames'][t]['tick'] and len(state['pads'])==4,'Time or hands')
                require(state['geometry']==Frame(stream,t).sha,'Unbound surfaces')
            require(stream.read(1)==b'','Unexpected geometry')
        switched=[t for t,s in enumerate(states) if s['row']['owner']==cue['receiver']]
        require(switched==list(range(cue['frame'],len(states))),'Receiver lost the object')
        print(i,len(states),switched[0],len(switched),flush=True)
        result.append(dict(copy=expected,frame=cue['frame'],duration=doc['duration'],fps=doc['fps'],
            files={s:sha(job/f'{i}.{s}') for s in ['states.json','world.json','mesh.gz','digits.bin']}))
    receipt=job/'receipt.json'
    if receipt.exists():require(read(receipt)==result,'Sample changed')
    else:write(receipt,result)


def run(playback):
    AREA.mkdir(exist_ok=True)
    require(shutil.disk_usage(AREA).free>850_000_000,'Low disk space')
    prior=play.HERE,play.AREA,play.prepare
    try:
        play.HERE,play.AREA,play.prepare=HERE,AREA,prepare
        job=play.run(BASE,playback,'history-plain')
    finally:
        play.HERE,play.AREA,play.prepare=prior
    verify(job)


if __name__=='__main__':
    if sys.argv[1]=='sample':run(local(BASE/'terrain',sys.argv[2]))
    elif sys.argv[1]=='verify':verify(local(AREA,sys.argv[2]))
    else:raise ValueError('Expected sample or verify')
