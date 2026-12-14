"""Import diagnostic-only takes into the private stage and resample every mesh."""
import importlib.util,os,sys,tempfile,time,shutil
from pathlib import Path
from ctypes import windll,c_size_t,byref
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from holdhost.capture import BASE,UNITY,DLL,cmd,sha,read,write,instrument
from terrain.native import fixtures
spec=importlib.util.spec_from_file_location('terrain_verify',HERE.parent/'terrain/verify.py')
verify=importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)
need=verify.require
AREA=BASE/'recouplehost'


def local(area,name):
    p=(area/name).resolve(strict=True)
    need(p.parent==area and p.is_dir(),'Unknown private folder')
    return p


def compile_private(host,meta,cache,job):
    orig=local(BASE/'terrain',meta['compile'])
    src=job/'sources'
    shutil.copytree(orig/'sources',src)
    need(sha(src/'TerrainProbe.cs')==meta['probe']==sha(HERE.parent/'terrain/TerrainProbe.cs'),'Probe changed')
    for file in src.rglob('*.cs'):
        code=file.read_text('utf8')
        file.write_text(code.replace(str(host/'cache'),str(cache)),'utf8')
    rsp=(orig/'build.rsp').read_text('utf8').replace(str(orig),str(job)).replace(str(host/DLL),str(job/'Assembly-CSharp.dll'))
    need('-out:"'+str(job/'Assembly-CSharp.dll')+'"' in rsp and str(orig) not in rsp,'Unsafe build')
    (job/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'build.json',dict(original=host.name,originalAssembly=meta['assembly'],
          assembly=sha(job/'Assembly-CSharp.dll'),probe=meta['probe']))


def check(job):
    run=read(job/'run.json')
    build=local(AREA,run['build'])
    meta=read(job/'build.json')
    need(sha(job/'Assembly-CSharp.dll')==meta['assembly'] and sha(job/'prior.dll')==meta['originalAssembly'],'Machine changed')
    need(fixtures(build,[])==read(job/'input.json')['jobs'],'Take changed')
    log=(job/'player.log').read_text('utf8',errors='replace')
    need('NullGfxDevice' in log and 'READBACK_COMPLETE' in log,'Incomplete run')
    records=read(build/'report.json')
    need(len(records)==len(run['reports'])==3,'Missing shot')
    reports=verify.verify(job)
    import numpy as np
    camera=None
    for item,value in zip(records,reports,strict=True):
        s=verify.Shot(job,item['label'])
        need(value['label']==s.label and item['review']['previewOnly'] and item['review']['issues'],'Missing warning')
        need('诊断试拍' in s.doc['title'] and len(s.surfaces)>0,'Missing rehearsal or surface')
        if camera is None:camera=s.doc['shots']
        need(camera==s.doc['shots'],'Camera changed')
        # Compare each final box centre with the unmodified rigid-body solver output.
        rawPath=(BASE.parent/item['file']).with_suffix('').with_suffix('.json')
        need(sha(rawPath)==item['proof'],'Source simulation changed')
        raw=read(rawPath)
        need(raw['boxId']==item['crate'] and len(raw['frames'])==s.frames,'Box track changed')
        centres=np.array([r['box']['position'] for r in raw['frames']])
        box=s.models[item['crate']].actual.astype(float)
        actual=(box.min(axis=1)+box.max(axis=1))*.5
        error=float(np.linalg.norm(actual-centres,axis=1).max()*1000)
        need(error<.01,('Box displacement',error))
        value.update(name=item['name'],boxMaxMM=error,panels=len(s.surfaces),previewOnly=True,issues=item['review']['issues'])
        print(value['name'],s.frames,value['skinMM'],error,value['horizontalMM'][item['crate']],flush=True)
    if (job/'check.json').is_file():
        need(read(job/'check.json')==reports,'Audit changed')
    else:write(job/'check.json',reports)


def run(build,play):
    meta=read(play/'run.json')['meta']
    machine=local(BASE/'terrain',meta['host'])
    need(machine.name.startswith('host-') and read(machine/'clone.json')['host']==machine.name and
         (machine/DLL).stat().st_nlink==1 and sha(machine/DLL)==meta['assembly'],'Incorrect private assembly')
    need(shutil.disk_usage(AREA).free>350_000_000,'Insufficient storage')
    mask,system=c_size_t(),c_size_t()
    pid=c_size_t(-1)
    need(windll.kernel32.GetProcessAffinityMask(pid,byref(mask),byref(system)) and
         windll.kernel32.SetProcessAffinityMask(pid,c_size_t(mask.value&-mask.value)),'CPU affinity')
    jobs=fixtures(build,[])
    job=Path(tempfile.mkdtemp(prefix='native-',dir=AREA))
    print(job,flush=True)
    for sub in ['tmp','localappdata','appdata','dist']:(job/sub).mkdir()
    os.environ.update(DIRECTOR_CPU_READBACK=str(job),TEMP=str(job/'tmp'),TMP=str(job/'tmp'),MAP_DIST=str(job/'dist'),
        DOTNET_CLI_HOME=str(job),LOCALAPPDATA=str(job/'localappdata'),APPDATA=str(job/'appdata'))
    write(job/'input.json',dict(jobs=jobs))
    with tempfile.TemporaryDirectory(dir=BASE.parent/'tmp',prefix='t-') as tmp:
        os.environ.update(TEMP=tmp,TMP=tmp)
        compile_private(machine,meta,tmp,job)
        with instrument(machine,job):
            exe=machine/'player/DirectorStudio.exe'
            start=time.monotonic()
            cmd([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
                 '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    need(sha(machine/DLL)==meta['assembly'],'Host not restored')
    reports=[]
    for request in jobs:
        label=request['label']
        result=read(job/(label+'.json'))
        result.pop('parts')
        result.update(label=label,saved=sha(job/(label+'.directorpack')),geometry=sha(job/(label+'.bin')))
        reports.append(result)
    write(job/'run.json',dict(build=build.name,seconds=time.monotonic()-start,meta=meta,reports=reports))
    check(job)


if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
