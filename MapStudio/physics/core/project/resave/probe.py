"""Run a private, single-core Player. Never use the installed editor or shared runtime tree."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from ctypes import byref, c_size_t, windll

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/'bundle'))
from bridge import install, patch

DEFAULT = Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
DLL = Path('player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')


def check(valid, msg):
    if not valid:
        raise ValueError(str(msg))


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def save(path, obj):
    with path.open('x', encoding='utf8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)


def execute(args, cwd, log):
    with log.open('xb') as f:
        with subprocess.Popen(args, cwd=cwd, stdout=f, stderr=subprocess.STDOUT,
                              creationflags=subprocess.CREATE_NO_WINDOW) as proc:
            try:
                end=time.monotonic()+900
                while proc.poll() is None:
                    if time.monotonic()>end:
                        raise TimeoutError(str(log))
                    if log.name=='stdout.log':
                        compact(log.parent.parent,log.parent)
                    time.sleep(.5)
            finally:
                if proc.poll() is None:
                    proc.kill()
    check(proc.returncode == 0, log)


def compact(area, job):
    # Replace only completed, byte-identical actor GLBs inside the test area.
    # No link to any incoming asset or other installation is ever created.
    cast=area/'private/player/DirectorStudio_Data/StreamingAssets/Casting'
    for name, master in model_files(cast).items():
        for item in list(job.rglob(name)):
            if not item.resolve().is_relative_to(area) or item.is_symlink():
                raise ValueError(item)
            try:
                if item.samefile(master) or item.stat().st_size != master.stat().st_size:
                    continue
                if sha(item) != name[:-4]:
                    continue
                temp=item.with_suffix('.link')
                os.link(master,temp)
                try:
                    os.replace(temp,item)
                finally:
                    temp.unlink(missing_ok=True)
            except (FileNotFoundError,PermissionError):
                continue


from functools import lru_cache


@lru_cache(None)
def model_files(cast):
    return {sha(f)+'.glb':f for f in cast.rglob('*.glb') if f.stat().st_size>20_000_000}


def setup(root):
    area = root/'resave'
    area.mkdir(exist_ok=True)
    kernel = windll.kernel32
    mask, other, process = c_size_t(), c_size_t(), c_size_t(-1)
    check(kernel.GetProcessAffinityMask(process, byref(mask), byref(other)), 'CPU mask')
    check(kernel.SetProcessAffinityMask(process, c_size_t(mask.value & -mask.value)), 'CPU affinity')
    os.environ.update(DOTNET_PROCESSOR_COUNT='1', DOTNET_CLI_TELEMETRY_OPTOUT='1', CUDA_VISIBLE_DEVICES='-1')
    for name, directory in [('TMP','tmp'),('TEMP','tmp'),('MAP_DIST','dist'),('APPDATA','app'),
                            ('LOCALAPPDATA','local'),('DOTNET_CLI_HOME','dotnet')]:
        folder=area/directory
        folder.mkdir(exist_ok=True)
        os.environ[name]=str(folder)
    return area


def instrument(src):
    # Eliminate the old external track override. Keep the existing digest producer.
    adapter=src/'Combined.cs'
    code=adapter.read_text('utf8')
    code=code[:code.index('        track=null;')]+'    }\n'+code[code.index('    WorldArm ReadArm()'):]
    code=code[:code.index('    void CombinedPose(')]+code[code.index('    string Geometry('):]
    adapter.write_text(code,'utf8')
    patch(adapter,'int count=(int)memory.Length;', 'int count=(int)memory.Length; InspectGeometry(buffer,count,tick);')
    watch=src/'ReadbackProbe.cs'
    patch(watch,'CombinedPose(frame,cue);','')
    patch(watch,'if(job.controls){TailPose(job);continue;}',
          'if(job.controls){var test=Resave(job);while(test.MoveNext())yield return test.Current;continue;}')
    patch(src/'HandSurface.cs','state.geometry=Geometry(t,Emit,file);','state.geometry=Geometry(t,Emit);')
    patch(src/'HandSurface.cs','using(var file=new BinaryWriter(File.Open(path+".bin",FileMode.CreateNew)))','')
    rt=src/'Runtime'
    patch(rt/'NativeFiles.cs','if (worker!=null) return;',
          'if (worker!=null) return;\n        ReviewIO.Dialog(title,extension,accept); return;')
    patch(rt/'DirectorApp.cs','filmStyle.UseProject(path);\n        Stage.Prepare(Project);\n        Evaluate();',
          'filmStyle.UseProject(path);\n        Stage.Prepare(Project);\n        Evaluate(); ReviewIO.AfterSwitch();')
    patch(rt/'ProjectFiles.cs','if (File.Exists(dest)) File.Replace(temp, dest, null);',
          'ReviewIO.BeforeCommit(dest); if (File.Exists(dest)) File.Replace(temp, dest, null);')
    shutil.copyfile(HERE/'Inspect.cs',src/'Inspect.cs')


def run(root, unity, mode):
    area=setup(root)
    original=root/'combined/private-wapinqvd'
    fixtures=root/'bundle/sample-OZt5dh'
    approved=read(fixtures/'report.json')
    check(sha(original/DLL)==read(original/'binding.json')['assembly'],'Wrong source assembly')
    check(all(sha(fixtures/(str(x['i'])+'.directorpack')) == x['linked'] for x in approved),'Input package digest')
    engine=area/'private'
    if not engine.exists():
        engine.mkdir()
        shutil.copytree(original/'player',engine/'player')
    check(engine.resolve()==engine and (engine/'player').resolve()==engine/'player','Expected private copy')
    for before in area.glob('bridge-*'):
        compact(area,before)
    job=Path(tempfile.mkdtemp(dir=area,prefix=mode+'-'))
    print(job,flush=True)
    os.environ['DIRECTOR_CPU_READBACK']=str(job)
    cache=job/'cache'
    cache.mkdir()
    src=job/'sources'
    shutil.copytree(original/'sources',src)
    for f in src.rglob('*.cs'):
        code=f.read_text('utf8')
        if str(original) in code:
            f.write_text(code.replace(str(original),str(job)),'utf8')
    # bridge.install only accepts sources beside a private executable. The
    # small loader is checked here, the actual runtime lives under private/.
    (job/'player').mkdir()
    shutil.copyfile(engine/'player/DirectorStudio.exe',job/'player/DirectorStudio.exe')
    linked=install(src,approved)
    instrument(src)
    if mode=='guard':
        from guard import protect
        protect(src)
    rsp=(original/'build.rsp').read_text('utf8')
    rsp=rsp.replace(str(original/'player'),str(engine/'player')).replace(str(original/'sources'),str(src))
    check(str(original) not in rsp and '-out:"'+str(engine/DLL)+'"' in rsp and
          all(str(area) in row for row in rsp.splitlines() if row.strip().startswith(('-out:', '-r:', '"'))),
          'Unexpected compiler target')
    rsp+='\n"'+str(linked)+'"\n"'+str(src/'Inspect.cs')+'"\n'
    (job/'build.rsp').write_text(rsp,'utf8')
    execute([unity/'NetCoreRuntime/dotnet.exe',unity/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],
            job,job/'build.log')
    shutil.copyfile(engine/DLL,job/'Assembly-CSharp.dll')
    jobs=[]
    for row in approved:
        label=str(row['i'])
        file=job/(label+'.directorpack')
        for name in [file.name,label+'-drift.directorpack']:
            shutil.copyfile(fixtures/name,job/name)
        for phase in ['edit','reopen']:
            shutil.copyfile(root/'combined/both-2z1ihbh5'/(label+'.plan.json'),job/(label+'-'+phase+'.plan.json'))
        jobs.append(dict(label=label,file=str(file),prop='other-'+label,controls=True,append=mode=='guard',
                         moveZ=.1 if row['i']==0 else -.1))
        shutil.copyfile(fixtures/(str(1-row['i'])+'.directorpack'),job/('other-'+label+'.directorpack'))
    save(job/'input.json',dict(jobs=jobs))
    save(job/'build.json',dict(mode=mode,assembly=sha(engine/DLL),original=sha(original/DLL),fixtures=fixtures.name,
                               files={str(f.name):sha(f) for f in [HERE/'Inspect.cs',HERE/'probe.py',
                               HERE.parent/'bundle/bridge.py',HERE.parent/'bundle/LinkedArm.cs']+
                               ([HERE/'guard.py'] if mode=='guard' else [])}))
    exe=engine/'player/DirectorStudio.exe'
    start=time.monotonic()
    execute([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
             '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    log=(job/'player.log').read_text('utf8',errors='replace')
    check('NullGfxDevice' in log and 'READBACK_COMPLETE' in log and not list(job.glob('*.combined.json')),job)
    check(all(sha(fixtures/(str(x['i'])+'.directorpack')) == x['linked'] for x in approved),'Source changed')
    save(job/'finished.json',dict(seconds=time.monotonic()-start,log=sha(job/'player.log')))
    print('Complete',job)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['bridge','guard'])
    p.add_argument('--project',type=Path,default=DEFAULT)
    p.add_argument('--unity',type=Path,default=Path('D:/ProgramFiles/Unity6.2/Editor/Data'))
    args=p.parse_args()
    run(args.project.resolve(strict=True),args.unity.resolve(strict=True),args.mode)
