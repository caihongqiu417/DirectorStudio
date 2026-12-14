"""Apply each rehearsal as one undoable edit in an isolated player."""
from pathlib import Path
import sys,shutil,gzip,json,tempfile,hashlib
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from exchange.playback import play,BASE,sha,read,write,local,require,document,Frame,integrate,module
AREA=BASE/'casttrial'

def pair(fixtures,i,record):
    control=local(BASE/'castinput',record['host'])
    stamp=control/'receipt.json'
    require(sha(stamp)==record['receipt'] and read(stamp)[i]['copy']==record['source'],'Wrong parent')
    current=fixtures/f'{i}.directorpack'
    original=control/current.name
    require(sha(original)==record['source'] and sha(current)==record['copy'],'Package changed')
    old,new=document(original),document(current)
    before,=old.pop('handoffs')
    cue,=new.pop('handoffs')
    require(old==new and before!=cue,'Invalid change')
    if record['mode']=='free':
        code,token,text=cue['holdTrack'].split('.',2)
        track=json.loads(text)
        require(not before.get('holdTrack') and code=='EX1' and
            token==record['token']==hashlib.sha256(text.encode()).hexdigest() and
            track['plan']==record['fit'] and track['source']==record['source'] and
            [k['tick'] for k in track['keys']]==record['ticks'],'Unexpected motion')
        before['holdTrack']=cue['holdTrack']
    else:
        require(record['mode']=='axis' and not record['ticks'],'Unsupported alternative')
        for k in ['giverGripNormal','receiverGripNormal']:
            require(not any(before[k].values()) and any(cue[k].values()),'Existing grip')
            before[k]=cue[k]
    require(before==cue,'Changed other cues')
    return original,current,cue

def prepare(job,fixtures,replay):
    rows=read(fixtures/'selection.json')
    jobs=[]
    for i,r in enumerate(rows):
        original,current,cue=pair(fixtures,i,r)
        shutil.copyfile(current,job/current.name)
        shutil.copyfile(original.parent/f'{i}.plan.json',job/f'{i}.plan.json')
        write(job/f'{i}.cue.json',cue)
        jobs.append(dict(file=str(original),label=str(i),single=True,surfaces=True,lengths=r['ticks']))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'selection.json')))

def check(job):
    prior=read(job/'selection.json')
    src=local(AREA,prior['build'])
    manifest=src/'selection.json'
    require(sha(manifest)==prior['manifest'],'Changed selection')
    log=(job/'player.log').read_text('utf8',errors='replace')
    build=read(job/'build.json')
    require('READBACK_COMPLETE' in log and 'NullGfxDevice' in log and
        sha(job/'prior.dll')==build['originalAssembly'] and sha(job/'Assembly-CSharp.dll')==build['assembly']
        and sha(job/'sources/HistoryProbe.cs')==build['probe'] and
        (job/'sources/HistoryProbe.cs').read_text('utf8')==(HERE/'HistoryProbe.cs').read_text('utf8')
        and (job/'sources/BothTracks.cs').read_text('utf8')==module(),'Changed build or failed capture')
    receipt=[]
    saved=[]
    for i,r in enumerate(read(manifest)):
        original,current,cue=pair(src,i,r)
        copy=job/current.name
        reopened=job/f'{i}-saved.directorpack'
        require(sha(copy)==r['copy'] and read(job/f'{i}.cue.json')==cue,'Wrong copy')
        doc=document(reopened)
        require(doc==document(copy) and all(log.count(f'TRIAL_CHECK {i} {step}')==1
            for step in ('confirm','undo','redo','reopen')),'Reopen mismatch')
        saved.append(sha(reopened))
        states=read(job/f'{i}.states.json')['states']
        world=read(job/f'{i}.world.json')
        require(world['checkedReverse']==len(states)==doc['duration']==len(world['frames']),'Incomplete replay')
        with gzip.open(job/f'{i}.mesh.gz','rb') as stream:
            for t,s in enumerate(states):
                require(s['row']['tick']==t==world['frames'][t]['tick'] and len(s['pads'])==4,'Wrong time')
                require(s['geometry']==Frame(stream,t).sha,'Mesh changed')
            require(not stream.read(1),'Extra frame')
        print(i,r['mode'],len(states),len(r['ticks']),flush=True)
        receipt.append(dict(copy=sha(copy),frame=cue['frame'],duration=doc['duration'],fps=doc['fps'],
            files={k:sha(job/f'{i}.{k}') for k in ['states.json','world.json','mesh.gz','digits.bin']}))
    for path,data in [(job/'receipt.json',receipt),(job/'reopen.json',saved)]:
        if path.exists():require(read(path)==data,'Changed receipt')
        else:write(path,data)

def run(build,host):
    require(shutil.disk_usage(AREA).free>900_000_000,'Low disk space')
    originals=play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE
    with tempfile.TemporaryDirectory(prefix='module-',dir=AREA) as folder:
        file=Path(folder)/'BothTracks.cs'
        file.write_text(module(),'utf8')
        try:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=HERE,AREA,prepare,integrate,file
            job=play.run(build,host,'history-trial')
        finally:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=originals
    check(job)

if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
