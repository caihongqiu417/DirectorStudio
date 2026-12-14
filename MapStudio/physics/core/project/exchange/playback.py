"""Install both compatible track types in the disposable test player only."""
from pathlib import Path
import sys,shutil,tempfile,json,hashlib,gzip
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from exchangehost.capture import play,BASE,sha,read,write,local,require,document,Frame
from install import integrate as previous
AREA=BASE/'exchange'


def integrate(contact,playback):
    contact,playback=previous(contact,playback)
    before='ApplyHoldTrack(project,frame,item,project.props.Find(p=>p.id==item.prop),propRoot(item.prop));'
    require(playback.count(before)==1,'Changed evaluation order')
    playback=playback.replace(before,'''{
                    if(item.holdTrack.StartsWith("EX1.",StringComparison.Ordinal))
                        holdStates[item.id]=EvaluateArmTrack(project,frame,item,project.props.Find(p=>p.id==item.prop),propRoot(item.prop));
                    else '''+before+'''
                }''')
    return contact,playback


def module():
    hold=(HERE.parent/'holdtrack/HoldTrack.cs').read_text('utf8')
    extra=(HERE/'Exchange.cs').read_text('utf8')
    return hold+'\n'+extra[extra.index('// Compiled alongside'):]


def prepare(job,fixtures,replay):
    manifest=read(fixtures/'report.json')
    original=local(BASE/'exchangehost',manifest['source'])
    family=manifest.get('family','exchangefit')
    require(family in ('exchangefit','farewell'),'Unknown fit type')
    plans=local(BASE/family,manifest['fit'])
    jobs=[]
    for i,row in enumerate(manifest['records']):
        current=fixtures/f'{i}.directorpack'
        source=original/current.name
        target=plans/f'{i}.target.json'
        require(sha(source)==row['source'] and sha(current)==row['signature'] and sha(target)==row['plan'],'Package binding')
        start=document(source)
        after=document(current)
        encoded=after['handoffs'][0].pop('holdTrack')
        prefix,token,data=encoded.split('.',2)
        patch=json.loads(data)
        require(prefix=='EX1' and token==row['token']==hashlib.sha256(data.encode()).hexdigest(),'Tape changed')
        require(start==after and patch['source']==sha(source) and patch['plan']==sha(target),'Outside track changed')
        require(row['changed']==[k['tick'] for k in patch['keys']],'Unexpected keys')
        saved=job/current.name
        shutil.copyfile(current,saved)
        shutil.copyfile(original/f'{i}.plan.json',job/f'{i}.plan.json')
        jobs.append(dict(file=str(saved),label=str(i),single=True,surfaces=True,lengths=row['changed']))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'report.json')))


def check(job):
    log=(job/'player.log').read_text('utf8',errors='replace')
    source=read(job/'selection.json')
    build=local(AREA,source['build'])
    require(sha(build/'report.json')==source['manifest'],'Input changed')
    manifest=read(build/'report.json')
    before=local(BASE/'exchangehost',manifest['source'])
    require(log.count('WORLD_REVERSE_OK')==len(manifest['records']) and 'NullGfxDevice' in log and
            'READBACK_COMPLETE' in log,'Incomplete playback')
    machine=read(job/'build.json')
    require(sha(job/'Assembly-CSharp.dll')==machine['assembly'] and sha(job/'prior.dll')==machine['originalAssembly']
            and (job/'sources/HistoryProbe.cs').read_text('utf8')==(HERE/'HistoryProbe.cs').read_text('utf8')
            and (job/'sources/BothTracks.cs').read_text('utf8')==module(),'Program changed')
    receipt=[]
    for i,row in enumerate(manifest['records']):
        path=job/f'{i}.directorpack'
        copy=job/f'{i}-saved.directorpack'
        a,b=document(path),document(copy)
        cue,=a['handoffs']
        require(sha(path)==row['signature'] and cue['holdTrack']==b['handoffs'][0]['holdTrack'],'Reopened tape')
        require(sha(before/path.name)==row['source'],'Original changed')
        states=read(job/f'{i}.states.json')['states']
        ref=read(before/f'{i}.states.json')['states']
        world=read(job/f'{i}.world.json')
        history=read(job/f'{i}.history.json')
        require(world['checkedReverse']==len(states)==a['duration']==len(world['frames'])==history['count'],'Incomplete frames')
        require(history['stages'][:12]==['open','remove','undo','redo','restore','timing','restore time','moved',
            'restore position','damaged','restore data','reopen'],'Missing history')
        require(history['status'][12:]==['已应用双臂避让' if t in row['changed'] else '' for t in range(len(states))],'Edit missing')
        require(sha(job/f'{i}.digits.bin')==sha(before/f'{i}.digits.bin'),'Reclassified fingers')
        with gzip.open(job/f'{i}.mesh.gz','rb') as stream:
            for t,(s,prior) in enumerate(zip(states,ref,strict=True)):
                require(s['geometry']==Frame(stream,t).sha and t==s['row']['tick']==world['frames'][t]['tick'],'Geometry')
                for field in ['owner','position','rotation','scale','reachable','contact']:
                    require(s['row'][field]==prior['row'][field],('Changed object or transfer',i,t,field))
            require(stream.read(1)==b'','Trailing frames')
        receipt.append(dict(copy=sha(path),frame=cue['frame'],duration=a['duration'],fps=a['fps'],
          files={s:sha(job/f'{i}.{s}') for s in ['states.json','world.json','mesh.gz','digits.bin']}))
        print(i,sha(copy),len(states),len(row['changed']),flush=True)
    if (job/'receipt.json').exists():require(read(job/'receipt.json')==receipt,'Measurements changed')
    else:write(job/'receipt.json',receipt)


def run(build,host):
    require(shutil.disk_usage(AREA).free>1_000_000_000,'Low disk space')
    originals=play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE
    with tempfile.TemporaryDirectory(prefix='module-',dir=AREA) as folder:
        file=Path(folder)/'BothTracks.cs'
        file.write_text(module(),'utf8')
        try:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=HERE,AREA,prepare,integrate,file
            job=play.run(build,host,'history-exchange')
        finally:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=originals
    check(job)


if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
