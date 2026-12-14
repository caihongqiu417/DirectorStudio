"""Re-evaluate a two-digit preview in an isolated rehearsal player."""
import os,sys,shutil,tempfile
from ctypes import byref,c_size_t,windll
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from holdhost.capture import BASE,UNITY,SOURCE,DLL,files,cmd,once,read,write,sha,instrument
AREA=BASE/'fingerhost'
REFERENCE=BASE/'holdhost/play-uqau3gyg'


def require(ok,message):
    if not ok:raise ValueError(str(message))


def local(area,name):
    path=(area/name).resolve(strict=True)
    require(path.parent==area and path.is_dir(),'Only private run names')
    return path


def build(job,host,cache):
    src=job/'sources'
    meta=read(SOURCE/'build.json')
    old=SOURCE.parent/meta['original']
    require(sha(SOURCE/'Assembly-CSharp.dll')==meta['assembly'],'Playback source changed')
    shutil.copytree(SOURCE/'sources',src)
    for f in src.rglob('*.cs'):
        code=f.read_text('utf8').replace(str(SOURCE),str(job)).replace(str(old),str(job))
        f.write_text(code.replace(str(job/'cache'),str(cache)),'utf8')
    stage=src/'HandSurface.cs'
    once(stage,'BindCombined(cue,job);','''BindCombined(cue,job);
        fit=JsonUtility.FromJson<FitClip>(File.ReadAllText(path+".fit.json"));
        targets=JsonUtility.FromJson<TargetTake>(File.ReadAllText(path+".target.json"));
        using var outputMesh=new BinaryWriter(new System.IO.Compression.GZipStream(
            File.Open(path+".mesh.gz",FileMode.CreateNew),System.IO.Compression.CompressionLevel.Fastest));''')
    once(stage,'state.geometry=Geometry(t,Emit);','state.geometry=Geometry(t,Emit,outputMesh);')
    once(stage,'File.WriteAllText(path+".states.json",','ResetFinger();targets=null;RestoreFit(prop.id,root);File.WriteAllText(path+".states.json",')
    once(src/'ReadbackProbe.cs','app.Seek(frame);','ResetFinger();app.Seek(frame);')
    once(src/'ReadbackProbe.cs','PropAnimation.Sample(prop, frame,',
         'PreviewFit(frame,prop.id,root);ShowFinger(cue,frame);PropAnimation.Sample(prop, frame,')
    rsp=(SOURCE/'build.rsp').read_text('utf8').replace(str(SOURCE),str(job)).replace(str(old/'player'),str(host/'player'))
    modules={}
    for file in [HERE/'FingerProbe.cs',HERE.parent/'holdhost/HoldReadback.cs']:
        dest=src/file.name
        shutil.copyfile(file,dest)
        modules[file.name]=sha(dest)
        rsp+='\n"'+str(dest)+'"\n'
    dest=job/'Assembly-CSharp.dll'
    require(str(SOURCE.parent) not in rsp and '-out:"'+str(dest)+'"' in rsp,'Compiler paths')
    (job/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'build.json',dict(original=host.name,originalAssembly=sha(host/DLL),assembly=sha(dest),modules=modules,source=meta['assembly']))


def capture(play,target):
    mask,system=c_size_t(),c_size_t()
    proc=c_size_t(-1)
    require(windll.kernel32.GetProcessAffinityMask(proc,byref(mask),byref(system)) and
            windll.kernel32.SetProcessAffinityMask(proc,c_size_t(mask.value&-mask.value)),'CPU affinity')
    proof=read(play/'run.json')['meta']
    host=local(BASE/'terrain',proof['host'])
    require(host.name.startswith('host-') and read(host/'clone.json')['host']==host.name and
            (host/DLL).stat().st_nlink==1 and sha(host/DLL)==proof['assembly'],'Wrong host')
    AREA.mkdir(exist_ok=True)
    require(shutil.disk_usage(AREA).free>850_000_000,'Insufficient storage')
    job=Path(tempfile.mkdtemp(prefix='host-',dir=AREA))
    print(job,flush=True)
    for sub in ['tmp','localappdata','appdata','dist']:(job/sub).mkdir()
    os.environ.update(DIRECTOR_CPU_READBACK=str(job),TEMP=str(job/'tmp'),TMP=str(job/'tmp'),MAP_DIST=str(job/'dist'),
        DOTNET_CLI_HOME=str(job),LOCALAPPDATA=str(job/'localappdata'),APPDATA=str(job/'appdata'))
    files(job)
    for k in ['0','1']:
        name=k+'.target.json'
        plan=read(target/name)
        require(sha(target/name)==read(target/(k+'.check.json'))['target'] and sha(job/(k+'.directorpack'))==plan['copy'],'Unbound target')
        for suffix in ['states.json','world.json','diff.bin','digits.bin']:
            require(plan['source'][suffix]==sha(REFERENCE/(k+'.'+suffix)),'Stale pose')
        shutil.copyfile(target/name,job/name)
    with tempfile.TemporaryDirectory(dir=job,prefix='cache-') as cache:
        build(job,host,cache)
        with instrument(host,job):
            exe=host/'player/DirectorStudio.exe'
            cmd([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
                 '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    require(sha(host/DLL)==proof['assembly'],'Test host not restored')
    log=(job/'player.log').read_text('utf8',errors='replace')
    require('READBACK_COMPLETE' in log and 'NullGfxDevice' in log and log.count('WORLD_REVERSE_OK')==2 and
            log.count('RESTORED_PREVIEW')==2,'Incomplete replay')
    write(job/'receipt.json',dict(source=target.name,assembly=proof['assembly'],files={
        file.name:sha(file) for file in job.iterdir() if file.suffix in ['.json','.directorpack','.gz','.bin']}))


if __name__=='__main__':
    capture(local(BASE/'terrain',sys.argv[1]),local(BASE/'fingertarget',sys.argv[2]))
