"""The anglecapture world probe and SDK conversion, with the audited retreat inputs."""
from lab import *
from contextlib import contextmanager
from ctypes import windll,byref,c_size_t

SDK=Path(__file__).resolve().parents[1]/'anglecapture'
sys.path.insert(0,str(SDK))
import verify as sdk
assert Path(sdk.__file__).resolve()==SDK/'verify.py'
EARLIER=BASE/'anglecapture/run-mocat580'
DLL=Path('player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')

def compileProbe(machine,job):
    ref=read(EARLIER/'build.json')
    assert sha(EARLIER/DLL)==ref['assembly']
    assert sha(EARLIER/'sources/World.cs')==ref['world']==sha(SDK/'World.cs')
    assert sha(machine/DLL)==read(machine/'binding.json')['assembly']
    shutil.copytree(EARLIER/'sources',job/'sources')
    for f in (job/'sources').rglob('*.cs'):
        text=f.read_text('utf8')
        if str(EARLIER) in text:f.write_text(text.replace(str(EARLIER),str(job)),'utf8')
    rsp=(EARLIER/'build.rsp').read_text('utf8')
    dst=job/'Assembly-CSharp.dll'
    rsp=rsp.replace(str(EARLIER/DLL),str(dst)).replace(str(EARLIER/'player'),str(machine/'player'))
    rsp=rsp.replace(str(EARLIER/'sources'),str(job/'sources'))
    assert str(EARLIER) not in rsp and '-out:"'+str(dst)+'"' in rsp
    assert all(str(AREA) in line for line in rsp.splitlines() if line.strip().startswith(('-out:','-r:','"')))
    (job/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'build.json',dict(original=machine.name,originalAssembly=sha(machine/DLL),assembly=sha(dst),
        world=sha(SDK/'World.cs'),conversion=sha(SDK/'verify.py'),source=sha(EARLIER/DLL)))

@contextmanager
def instrument(machine,job):
    # Reuse only the local retreat runtime. Both assembly versions stay on disk.
    target=machine/DLL
    assert target.resolve().is_relative_to(machine) and not target.is_symlink()
    build=read(job/'build.json')
    assert sha(target)==build['originalAssembly']
    original=job/'prior.dll'
    shutil.copyfile(target,original)
    assert sha(original)==build['originalAssembly']
    try:
        shutil.copyfile(job/'Assembly-CSharp.dll',target)
        assert sha(target)==build['assembly']
        yield
    finally:
        shutil.copyfile(original,target)
        assert sha(target)==build['originalAssembly']

def capture(machine,audit):
    job=fresh('world')
    mask,system=c_size_t(),c_size_t()
    process=c_size_t(-1)
    assert windll.kernel32.GetProcessAffinityMask(process,byref(mask),byref(system))
    assert windll.kernel32.SetProcessAffinityMask(process,c_size_t(mask.value&-mask.value))
    for sub in ['cache','tmp','dist','appdata','localappdata']:(job/sub).mkdir()
    os.environ.update(TEMP=str(job/'tmp'),TMP=str(job/'tmp'),APPDATA=str(job/'appdata'),
        LOCALAPPDATA=str(job/'localappdata'),DIRECTOR_CPU_READBACK=str(job),MAP_DIST=str(job/'dist'))
    compileProbe(machine,job)
    jobs=[]
    for k,record in read(audit/'report.json').items():
        assert k in REFERENCE and record['clear'] and record['giverAndPropExact'] and record['focusPassed']
        mesh=local(record['mesh'])
        file=job/(k+'.directorpack')
        shutil.copyfile(mesh/file.name,file)
        assert sha(file)==record['copy']==sha(local(record['selected'])/file.name)
        plan=k+'.plan.json'
        shutil.copyfile(mesh/plan,job/plan)
        assert sha(job/plan)==read(mesh/'run.json')['inputs'][k]['plan']
        jobs.append(dict(label=k,file=str(file),surfaces=True))
    write(job/'input.json',dict(jobs=jobs))
    start=time.monotonic()
    with instrument(machine,job):
        exe=machine/'player/DirectorStudio.exe'
        cmd([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
          '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    record=dict(seconds=time.monotonic()-start,jobs=len(jobs),playerLog=sha(job/'player.log'),audit=audit.name)
    write(job/'capture.json',record)
    return job

def verify(job):
    record=read(job/'capture.json')
    audit=local(record['audit'])
    log=(job/'player.log').read_text('utf8')
    assert record['playerLog']==sha(job/'player.log') and 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log
    assert log.count('WORLD_REVERSE_OK')==record['jobs'] and not list(job.glob('*.combined.json'))
    build=read(job/'build.json')
    assert sha(job/'Assembly-CSharp.dll')==build['assembly'] and sha(SDK/'World.cs')==build['world']
    assert sha(SDK/'verify.py')==build['conversion']
    results=[]
    for k,s in read(audit/'report.json').items():
        assert sha(job/(k+'.directorpack'))==s['copy']
        path=job/(k+'.states.json')
        source=local(s['mesh'])/path.name
        assert sha(path)==s['states']==sha(source)
        states=read(path)['states']
        world=read(job/(k+'.world.json'))
        assert world['duration']==world['checkedReverse']==len(states)==len(world['frames'])==s['frames']
        assert world['fps']==s['fps']
        template=read(EARLIER/(k+'.actors.json'))['frames'][0]['actors']
        frames=[];digits=[];signs=[]
        for t,(state,raw) in enumerate(zip(states,world['frames'],strict=True)):
            assert state['row']['tick']==raw['tick']==t
            actors,fingers=sdk.convert(raw,state,template)
            frames.append(dict(tick=t,actors=actors))
            digits.append(dict(tick=t,actors=fingers))
            signs.append(dict(tick=t,geometry=state['geometry'],state=sdk.digest(state),
                world=sdk.digest(raw),actors=sdk.digest(actors)))
        meta=dict(copy=s['copy'],fps=s['fps'],duration=len(frames))
        ah=sdk.persist(job/(k+'.actors.json'),dict(**meta,frames=frames))
        fh=sdk.persist(job/(k+'.digits.json'),dict(**meta,order=sdk.SLOTS,frames=digits))
        missing={a['id']:{side:[slot for slot,p in zip(sdk.SLOTS,values) if p is None]
            for side,values in a['hands'].items()} for a in digits[0]['actors']}
        results.append(dict(label=k,**meta,audit=audit.name,mesh=s['mesh'],reverse=len(frames),
            rig={a['id']:len(a['joints']) for a in frames[0]['actors']},missing=missing,
            states=sha(path),reference=sha(source),world=sha(job/(k+'.world.json')),actors=ah,digits=fh,frames=signs))
        print(k,ah,results[-1]['rig'],flush=True)
    sdk.persist(job/'verified.json',results)
if __name__=='__main__':
    verify(local(sys.argv[1]) if len(sys.argv)==2 else capture(local(sys.argv[1]),local(sys.argv[2])))
