"""Build a disposable local player with compatible EX1 and EX2 tracks."""
from pathlib import Path
from types import FunctionType
import sys,hashlib,json,gzip,struct,tempfile,shutil
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from exchange import playback as prior
from exchangehost.capture import play,BASE,sha,read,write,local,require,document

AREA=BASE/'swivel'
def replace(text,old,new):
    require(text.count(old)==1,'Private player source changed: '+old)
    return text.replace(old,new)

def integrate(contact,playback):
    a,b=prior.integrate(contact,playback)
    key='item.holdTrack.StartsWith("EX1.",StringComparison.Ordinal)'
    return a,replace(b,key,key+'||item.holdTrack.StartsWith("EX2.",StringComparison.Ordinal)')

def module():
    source=prior.module()
    source=replace(source,'string schema,source,plan,states,world,asset;',
        'string schema,source,plan,states,world,asset,parent,parentPlan,parentWorld;')
    source=replace(source,'if(p==null||p.schema!="cine/exchange@1"||','''bool pivot=text.StartsWith("EX2.",StringComparison.Ordinal);
        if(p==null||p.schema!=(pivot?"cine/swivel@1":"cine/exchange@1")||
           (pivot&&(!HoldDigest(p.parent)||!HoldDigest(p.parentPlan)||!HoldDigest(p.parentWorld)))||''')
    # At the transfer itself EX2 can rotate the giver's elbow only. No receiver key,
    # not even a submillimetre motion of the hand, is valid at this instant.
    return replace(source,'||k.tick==p.link.frame||','''||
                (k.tick==p.link.frame&&(!pivot||k.give==null||!k.give.active||
                  !k.give.c.Equals(k.give.nextC)||k.take==null||k.take.active))||''')

def probe():
    read_cs=lambda p:p.read_text('utf-8-sig')
    text=replace(read_cs(prior.HERE/'HistoryProbe.cs'),'tape.StartsWith("EX1.")','tape.StartsWith("EX2.")')
    text=replace(text,'            Early(job);','            CaptureCover(path);\n            Early(job);')
    return text+'\n'+read_cs(HERE/'Cover.cs')+'\n'+read_cs(HERE.parent/'armcover/ArmCover.cs')

def prepare(job,fixtures,replay):
    m=read(fixtures/'report.json')
    original=local(BASE/'exchangehost',m['source'])
    previous=local(BASE/'exchange',m['parent'])
    plans=local(BASE/'armplane',m['poles'])
    (job/'parent').mkdir()
    jobs=[]
    for i,r in enumerate(m['records']):
        path=fixtures/f'{i}.directorpack'
        parent=previous/path.name
        target=plans/f'{i}.pole.json'
        require(sha(original/path.name)==r['source'] and sha(path)==r['signature'] and sha(parent)==r['parent']
            and sha(target)==r['plan'] and read(target)['copy']==r['parent'],'Unbound rehearsal')
        a,b,c=document(original/path.name),document(parent),document(path)
        base=b['handoffs'][0].pop('holdTrack')
        prefix,token,data=c['handoffs'][0].pop('holdTrack').split('.',2)
        require(a==b==c and prefix=='EX2' and token==r['token']==hashlib.sha256(data.encode()).hexdigest(),
                'Changed project or track')
        patch=json.loads(data)
        require(patch['schema']=='cine/swivel@1' and all(patch[f]==r[f] for f in ('plan','parent','source'))
                and r['changed']==[k['tick'] for k in patch['keys']],'Mismatched intervention')
        require(patch.get('calibration')==r.get('calibration'),'Axis plan changed')
        if 'twist' in m:
            twist=local(BASE/'twistplane',m['twist'])/f'{i}.twist.json'
            require(sha(twist)==r['calibration']['axis'] and read(twist)['copy']==r['calibration']['base'],
                    'Axis plan or input changed')
        changed=[f['tick'] for f in read(target)['frames'] if f['radians']!=0]
        require(r['pivot']==changed and changed,'Empty or invalid pivot')
        saved=job/path.name
        shutil.copyfile(path,saved)
        shutil.copyfile(original/f'{i}.plan.json',job/f'{i}.plan.json')
        write(job/f'{i}.cover.json',dict(parent=base,first=min(changed),last=max(changed)))
        jobs.append(dict(file=str(saved),label=str(i),single=True,surfaces=True,lengths=r['changed']))
    write(job/'input.json',dict(jobs=jobs))
    write(job/'selection.json',dict(build=fixtures.name,manifest=sha(fixtures/'report.json')))

def check(job):
    manifest=read(local(AREA,read(job/'selection.json')['build'])/'report.json')
    require((job/'sources/HistoryProbe.cs').read_text('utf-8-sig')==probe(),'Coverage program changed')
    with tempfile.TemporaryDirectory(dir=AREA,prefix='check-') as folder:
        p=Path(folder)
        (p/'HistoryProbe.cs').write_text(probe(),'utf8')
        verify=FunctionType(prior.check.__code__,dict(prior.check.__globals__,AREA=AREA,HERE=p,module=module))
        verify(job)
    covers=[]
    for i,r in enumerate(manifest['records']):
        for folder in [job/'parent',job]:
            path=folder/f'{i}.arms.gz'
            with gzip.open(path,'rb') as raw:
                magic,first,last=struct.unpack('<3i',raw.read(12))
                require(magic==0x41524d31 and first==min(r['pivot']) and last==max(r['pivot']),'Incomplete coverage')
                while raw.read(1<<20):pass
            covers.append(dict(file=path.relative_to(job).as_posix(),sha=sha(path),first=first,last=last))
    if (job/'covers.json').exists():require(covers==read(job/'covers.json'),'Coverage changed')
    else:write(job/'covers.json',covers)
    print('Coverage verified',job,flush=True)

def run(build,host):
    require(shutil.disk_usage(AREA).free>1_500_000_000,'Low disk space')
    old=play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE
    with tempfile.TemporaryDirectory(dir=AREA,prefix='module-') as folder:
        root=Path(folder)
        file=root/'BothTracks.cs'
        file.write_text(module(),'utf8')
        (root/'HistoryProbe.cs').write_text(probe(),'utf8')
        try:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=root,AREA,prepare,integrate,file
            job=play.run(build,host,'history-swivel')
        finally:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=old
    check(job)

if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
