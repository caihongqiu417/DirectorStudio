"""Exercise in-project hold tracks. Only the dedicated private runtime is instrumented."""
from pathlib import Path
import sys,os,shutil,tempfile,zipfile,json,math
from ctypes import windll,c_size_t,byref

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from holdhost.capture import BASE,SOURCE,cmd,read,write,sha,UNITY,instrument,DLL
from install import integrate, SOURCE as MODULE

AREA=BASE/'holdtrack'
REFERENCE=BASE/'holdhost/play-uqau3gyg'
SUCCESS=['b77a158fb99ee993c6472a0588385beb454109f681ce890d027b481e91fa0524',
         '984dd0362c99fcdde760356c2b76409d258f8fba7987896884ae5691cf133d54']


def require(ok,why):
    if not ok:
        raise ValueError(str(why))


def local(area,name):
    path=(area/name).resolve(strict=True)
    require(path.parent==area and path.is_dir(),'Only private run names')
    return path


def compile_host(machine,job,cache):
    src=job/'sources'
    meta=read(SOURCE/'build.json')
    require(sha(SOURCE/'Assembly-CSharp.dll')==meta['assembly'],'Reference was modified')
    prior=SOURCE.parent/meta['original']
    shutil.copytree(SOURCE/'sources',src)
    for f in src.rglob('*.cs'):
        text=f.read_text('utf8').replace(str(SOURCE),str(job)).replace(str(prior),str(job))
        text=text.replace(str(job/'cache'),str(cache))
        if f.name=='ReadbackProbe.cs':
            text=text[:text.index('    IEnumerator Run()')]+text[text.index('    IEnumerator Start()'):]
        if f.name=='HandSurface.cs':
            text=text.replace('BindCombined(cue,job);','''BindCombined(cue,job);
        using var replay=job.single||job.append?new BinaryWriter(new System.IO.Compression.GZipStream(
            File.Open(path+".mesh.gz",FileMode.CreateNew),System.IO.Compression.CompressionLevel.Fastest)):null;''')
            text=text.replace('state.geometry=Geometry(t,Emit);','state.geometry=Geometry(t,Emit,replay);')
        f.write_text(text,'utf8')
    model=src/'Runtime/ActorContact.cs'
    live=src/'Runtime/StagePlayback.Contact.cs'
    a,b=integrate(model.read_text('utf8'),live.read_text('utf8'))
    model.write_text(a,'utf8')
    live.write_text(b,'utf8')
    dest=job/'Assembly-CSharp.dll'
    rsp=(SOURCE/'build.rsp').read_text('utf8').replace(str(SOURCE),str(job)).replace(str(prior/'player'),str(machine/'player'))
    require(str(SOURCE.parent) not in rsp and '-out:"'+str(dest)+'"' in rsp,'Compiler paths')
    for file in [MODULE,HERE/'HistoryProbe.cs']:
        target=src/file.name
        shutil.copyfile(file,target)
        rsp+='\n"'+str(target)+'"\n'
    (job/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'build.json',dict(original=machine.name,originalAssembly=sha(machine/DLL),assembly=sha(dest),
        source=meta['assembly'],module=sha(MODULE),probe=sha(HERE/'HistoryProbe.cs')))


def prepare(job,roots,replay=None):
    entries=[]
    meta=read(roots/'report.json')
    for i,entry in enumerate(meta):
        k=str(i)
        before=SOURCE/(k+'.directorpack')
        copy=roots/before.name
        control=BASE/'git07'/(k+'-undo.directorpack')
        require(sha(before)==entry['source'] and sha(copy)==entry['signature'] and sha(control)==SUCCESS[i],'Unverified source')
        shutil.copyfile(copy,job/copy.name)
        shutil.copyfile(control,job/('plain-'+k+'.directorpack'))
        shutil.copyfile(SOURCE/(k+'.plan.json'),job/(k+'.plan.json'))
        tick=max(entry['rows'],key=lambda r:math.hypot(*r['deltaMm']))['tick']
        entries.append(dict(label=k,file=str(job/copy.name),surfaces=True,append=True,lengths=[tick]))
        entries.append(dict(label='plain-'+k,file=str(job/('plain-'+k+'.directorpack')),controls=True))
    if replay is not None:
        key=str(int(replay.split('-')[1]))
        entries=[dict(next(row for row in entries if row['label']==key),append=True)]
    write(job/'input.json',dict(jobs=entries))
    write(job/'selection.json',dict(fixtures=roots.name,manifest=sha(roots/'report.json')))


def document(path):
    with zipfile.ZipFile(path) as f:
        return json.loads(f.read('project.director'))


def verify(job,*rechecks):
    meta=read(job/'selection.json')
    fixtures=local(AREA,meta['fixtures'])
    require(sha(fixtures/'report.json')==meta['manifest'],'Rehearsal manifest changed')
    pairs={}
    for i in range(0,len(rechecks),2):
        warm,cold=[local(AREA,n) for n in rechecks[i:i+2]]
        pairs[read(cold/'selection.json')['k']]=(warm,cold)
    log=(job/'player.log').read_text('utf8',errors='replace')
    require('READBACK_COMPLETE' in log and 'NullGfxDevice' in log and log.count('WORLD_REVERSE_OK')==2 and
            log.count('TRACK_REOPENED')==2,'Incomplete host run')
    results=[]
    for i,entry in enumerate(read(fixtures/'report.json')):
        k=str(i)
        archive=job/(k+'.directorpack')
        output=job/(k+'-saved.directorpack')
        require(sha(SOURCE/archive.name)==entry['source'] and sha(archive)==entry['signature']==sha(fixtures/archive.name),'Input changed')
        a,b=document(archive),document(output)
        tape=a['handoffs'][0]['holdTrack']
        require(tape[:64]==entry['token'] and tape==b['handoffs'][0]['holdTrack'],'Saved track changed')
        require(a['handoffs'][0]['missOnPurpose']==b['handoffs'][0]['missOnPurpose'],'Intent changed')
        history=read(job/(k+'.history.json'))
        require(history['steps']==['opened','removed','undo','redo','restored','damaged','restore content',
            'changed timing','restore timing','changed pose','restore pose','changed partner','restore partner',
            'changed grip','restore grip','reopened'],'History')
        require(sha(job/('plain-'+k+'.directorpack'))==SUCCESS[i],'Ordinary project changed')
        plain=read(job/('plain-'+k+'-read.json'))
        require(plain['backward'][::-1]==plain['forward'] and not plain['miss'],'Control replay')
        states=read(job/(k+'.states.json'))['states']
        reference=read(REFERENCE/(k+'.states.json'))['states']
        require(len(states)==len(reference)==entry['duration'],'Length changed')
        detail=None
        if states!=reference:
            require(k in pairs,'Reopened geometry or pose mismatch. Supply paired history and standalone rechecks for '+k)
            from surfaces import compare
            detail=compare(*pairs[k],k,states,reference,output,archive)
        require(sha(job/(k+'.world.json'))==sha(REFERENCE/(k+'.world.json')),'World skeleton changed')
        require(sha(job/(k+'.digits.bin'))==sha(REFERENCE/(k+'.digits.bin')),'Finger labels changed')
        switched=[r['tick'] for r in plain['forward'] if r['owner']==plain['receiver']]
        info=dict(id=i,saved=sha(output),copy=sha(archive),world=sha(job/(k+'.world.json')),
            frames=len(states),history=history['steps'],geometry=sha(job/(k+'.states.json')),
            controlFrames=len(plain['forward']),received=switched,control=SUCCESS[i],surfaceCheck=detail)
        require(switched==list(range(document(job/('plain-'+k+'.directorpack'))['handoffs'][0]['frame'],len(plain['forward']))),
                'Receiver did not keep the object')
        results.append(info)
        print(i,len(states),history['tick'],switched[:1],len(switched),flush=True)
    if (job/'result.json').exists():
        require(read(job/'result.json')==results,'Result mismatch')
    else:
        write(job/'result.json',results)


def run(fixtures,play,replay=None):
    mask,system=c_size_t(),c_size_t()
    proc=c_size_t(-1)
    require(windll.kernel32.GetProcessAffinityMask(proc,byref(mask),byref(system)) and
            windll.kernel32.SetProcessAffinityMask(proc,c_size_t(mask.value&-mask.value)),'CPU affinity')
    proof=read(play/'run.json')['meta']
    machine=local(BASE/'terrain',proof['host'])
    require(machine.name.startswith('host-') and read(machine/'clone.json')['host']==machine.name and
            (machine/DLL).stat().st_nlink==1 and sha(machine/DLL)==proof['assembly'],'Wrong machine')
    require(shutil.disk_usage(AREA).free>(1_300_000_000 if replay is None else 500_000_000),'Insufficient private storage')
    job=Path(tempfile.mkdtemp(prefix='host-',dir=AREA))
    print(job,flush=True)
    for name in ['tmp','appdata','localappdata','dist']:
        (job/name).mkdir()
    os.environ.update(DIRECTOR_CPU_READBACK=str(job),TEMP=str(job/'tmp'),TMP=str(job/'tmp'),MAP_DIST=str(job/'dist'),
        DOTNET_CLI_HOME=str(job),LOCALAPPDATA=str(job/'localappdata'),APPDATA=str(job/'appdata'))
    if replay is None or replay.startswith('history-'):
        prepare(job,fixtures,replay)
    else:
        k=str(int(replay))
        saved=fixtures/(k+'-saved.directorpack')
        shutil.copyfile(SOURCE/(k+'.plan.json'),job/(k+'.plan.json'))
        write(job/'selection.json',dict(fromRun=fixtures.name,saved=sha(saved),k=k))
        write(job/'input.json',dict(jobs=[dict(label=k,file=str(saved),surfaces=True,single=True)]))
    with tempfile.TemporaryDirectory(prefix='cache-',dir=job) as folder:
        compile_host(machine,job,folder)
        launch(machine,job)
    require(sha(machine/DLL)==proof['assembly'],'Test host not restored')
    if replay is None:
        checks=[]
        for i in range(len(read(fixtures/'report.json'))):
            k=str(i)
            rows=lambda root:read(root/(k+'.states.json'))['states']
            if rows(job)!=rows(REFERENCE):
                checks.extend([job.name,run(job,play,k).name])
        verify(job,*checks)
    return job


def launch(machine,job):
    with instrument(machine,job):
        exe=machine/'player/DirectorStudio.exe'
        cmd([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
             '-logFile',job/'player.log'],exe.parent,job/'stdout.log')


if __name__=='__main__':
    if sys.argv[1]=='verify':
        verify(local(AREA,sys.argv[2]),*sys.argv[3:])
    else:
        run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]),*sys.argv[3:])
