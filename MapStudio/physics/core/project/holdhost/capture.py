"""Exercise a preview in the disposable terrain test runtime, then restore its private assembly."""
import os, sys, math, shutil
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'retreat'))
from world import instrument, DLL
from lab import BASE, UNITY, cmd, read, write, sha
import tempfile

AREA=BASE/'holdhost'
AREA.mkdir(exist_ok=True)
SOURCE=BASE/'retreat/world-1opy8km6'
FIT=BASE/'holdfit/check-RD4J1b'


def once(file,a,b):
    text=file.read_text('utf8')
    if text.count(a)!=1:
        raise ValueError(a)
    file.write_text(text.replace(a,b),'utf8')


def compile_private(job,machine):
    src=job/'sources'
    shutil.copytree(SOURCE/'sources',src)
    meta=read(SOURCE/'build.json')
    old=SOURCE.parent/meta['original']
    if sha(SOURCE/'Assembly-CSharp.dll')!=meta['assembly']:
        raise ValueError('Frozen reference changed')
    for f in src.rglob('*.cs'):
        text=f.read_text('utf8')
        f.write_text(text.replace(str(SOURCE),str(job)).replace(str(old),str(job)),'utf8')
    extra=src/'HoldReadback.cs'
    shutil.copyfile(HERE/extra.name,extra)
    stage=src/'HandSurface.cs'
    once(stage,'BindCombined(cue,job);','''BindCombined(cue,job);
        fit=JsonUtility.FromJson<FitClip>(File.ReadAllText(path+".fit.json"));
        using var diff=new BinaryWriter(File.Open(path+".diff.bin",FileMode.CreateNew));''')
    once(stage,'state.geometry=Geometry(t,Emit);','state.geometry=Geometry(t,Emit,shifted?diff:null);')
    once(stage,'File.WriteAllText(path+".states.json",','RestoreFit(prop.id,root);\n            File.WriteAllText(path+".states.json",')
    once(src/'ReadbackProbe.cs','PropAnimation.Sample(prop, frame,','PreviewFit(frame,prop.id,root);\n        PropAnimation.Sample(prop, frame,')
    rsp=(SOURCE/'build.rsp').read_text('utf8').replace(str(SOURCE),str(job)).replace(str(old/'player'),str(machine/'player'))
    rsp+='\n"'+str(extra)+'"\n'
    dest=job/'Assembly-CSharp.dll'
    if str(SOURCE.parent) in rsp or '-out:"'+str(dest)+'"' not in rsp:
        raise ValueError('Compiler isolation')
    (job/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'build.json',dict(original=machine.name,originalAssembly=sha(machine/DLL),assembly=sha(dest),
        source=meta['assembly'],observer=sha(extra),binding=sha(FIT/'binding.json')))


def files(job):
    def unity(p):
        x,y,z=p
        if not all(math.isfinite(v) for v in p):
            raise ValueError('Non-finite preview')
        return dict(x=-x,y=y,z=z)
    entries=[]
    for k,binding in read(FIT/'binding.json').items():
        if k not in ('0','1'):
            raise ValueError('Unknown input')
        for suffix,field in [('.plan.json','plan'),('.scan.json','scan'),('.report.json','report')]:
            if sha(FIT/(k+suffix))!=binding[field]:
                raise ValueError('Preview evidence changed')
        plan=read(FIT/(k+'.plan.json'))
        source=SOURCE/(k+'.directorpack')
        if not (plan['previewOnly'] and sha(source)==binding['copy']==plan['copy'] and
                plan['states']==sha(SOURCE/(k+'.states.json'))):
            raise ValueError('Unbound trial')
        dest=job/source.name
        shutil.copyfile(source,dest)
        shutil.copyfile(SOURCE/(k+'.plan.json'),job/(k+'.plan.json'))
        frames=[dict(tick=row['tick'],before=unity(row['position']),delta=unity(row['delta'])) for row in plan['frames']]
        write(job/(k+'.fit.json'),dict(prop=plan['prop'],frames=frames))
        entries.append(dict(label=k,file=str(dest),surfaces=True))
    write(job/'input.json',dict(jobs=entries))


def verify(job):
    log=(job/'player.log').read_text('utf8',errors='replace')
    if not all(s in log for s in ['READBACK_COMPLETE','NullGfxDevice']) or log.count('WORLD_REVERSE_OK')!=2 or log.count('RESTORED_PREVIEW')!=2:
        raise ValueError('Player did not restore or rewind')
    results=[]
    for k,binding in read(FIT/'binding.json').items():
        if sha(job/(k+'.directorpack'))!=binding['copy'] or sha(SOURCE/(k+'.directorpack'))!=binding['copy']:
            raise ValueError('Source changed')
        previous=read(SOURCE/(k+'.states.json'))['states']
        after=read(job/(k+'.states.json'))['states']
        frames=read(job/(k+'.fit.json'))['frames']
        changed=[]
        for frame,a,b in zip(frames,previous,after,strict=True):
            tick=frame['tick']
            for key in ['fingers','arm','elbows','shoulders','pads']:
                if a[key]!=b[key]:
                    raise ValueError((k,tick,key))
            if not any(frame['delta'].values()):
                if a!=b:
                    raise ValueError((k,tick,'unchanged'))
            else:
                changed.append(tick)
                for key in 'xyz':
                    if abs(a['row']['position'][key]+frame['delta'][key]-b['row']['position'][key])>1e-6:
                        raise ValueError('Unexpected translation')
        results.append(dict(k=k,frames=len(after),changed=changed,diff=sha(job/(k+'.diff.bin')),copy=binding['copy']))
    if (job/'report.json').exists():
        if results!=read(job/'report.json'):
            raise ValueError('Readback changed')
    else:
        write(job/'report.json',results)
    print(results)


def capture(play):
    from ctypes import windll,byref,c_size_t
    mask,system=c_size_t(),c_size_t()
    process=c_size_t(-1)
    if not windll.kernel32.GetProcessAffinityMask(process,byref(mask),byref(system)) or not windll.kernel32.SetProcessAffinityMask(process,c_size_t(mask.value&-mask.value)):
        raise RuntimeError('Cannot reproduce single-worker CPU environment')
    if not play.is_dir() or play.parent!=BASE/'terrain':
        raise ValueError('Private terrain run required')
    proof=read(play/'run.json')['meta']
    machine=(play.parent/proof['host']).resolve(strict=True)
    if not (machine.parent==play.parent and machine.name.startswith('host-') and
            read(machine/'clone.json')['host']==machine.name and (machine/DLL).stat().st_nlink==1 and
            sha(machine/DLL)==proof['assembly']):
        raise ValueError('Test machine does not match its receipt')
    job=Path(tempfile.mkdtemp(prefix='play-',dir=AREA))
    print(job,flush=True)
    for sub in ['cache','tmp','localappdata','appdata','dist']:
        (job/sub).mkdir()
    os.environ.update(DIRECTOR_CPU_READBACK=str(job),TEMP=str(job/'tmp'),TMP=str(job/'tmp'),MAP_DIST=str(job/'dist'),
        DOTNET_CLI_HOME=str(job),LOCALAPPDATA=str(job/'localappdata'),APPDATA=str(job/'appdata'))
    files(job)
    compile_private(job,machine)
    with instrument(machine,job):
        exe=machine/'player/DirectorStudio.exe'
        cmd([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
             '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    if sha(machine/DLL)!=proof['assembly']:
        raise ValueError('Private runtime restoration failed')
    verify(job)


if __name__=='__main__':
    if sys.argv[1]=='verify':
        verify(Path(sys.argv[2]))
    else:
        capture(Path(sys.argv[1]).resolve(strict=True))
