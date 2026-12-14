"""Isolated CPU capture. Only the copied source tree is instrumented."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import time

HERE = Path(__file__).resolve().parent
ASSEMBLY = Path('player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')
DEFAULT = Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
AUDITS = ['audit-qw1otwbf/0.json', 'audit-yl7h4_mg/1.json']


def require(value, reason):
    if not value:
        raise ValueError(str(reason))


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    with path.open('x', encoding='utf8') as output:
        json.dump(value, output, ensure_ascii=False, allow_nan=False, separators=(',', ':'))


def sha(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def local(parent, name):
    path = (parent/name).resolve(strict=True)
    require(path.parent == parent and path.is_dir(), name)
    return path


def fixtures(root):
    for entry in AUDITS:
        audit = root/'handle'/entry
        label = audit.stem
        report = read(audit)
        mesh = local(root/'handle', report['mesh'])
        package = local(root/'handle', report['copies'])/(label+'.directorpack')
        require(sha(package) == report['copy'] == sha(mesh/package.name), package)
        plan = read(mesh/(label+'.plan.json'))['trials']
        require(len(plan) == 1 and not plan[0].get('key') and
                plan[0]['ticks'] == list(range(len(report['rows']))), 'Unmodified full take required')
        yield label, audit, mesh, package


def execute(command, cwd, logfile):
    with logfile.open('xb') as out:
        proc = subprocess.Popen(command, cwd=cwd, stdout=out, stderr=subprocess.STDOUT,
                                creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            if proc.wait(timeout=600):
                raise RuntimeError(logfile)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()


def replace(path, old, new):
    text = path.read_text('utf8')
    require(text.count(old) == 1, path.name+' changed')
    path.write_text(text.replace(old, new), 'utf8')


def build(original, job, unity):
    require(sha(original/ASSEMBLY) == read(original/'binding.json')['assembly'], 'Source Player changed')
    for folder in ['sources', 'player']:
        shutil.copytree(original/folder, job/folder)
    src = job/'sources'
    shutil.copyfile(HERE/'World.cs', src/'World.cs')
    for path in src.rglob('*.cs'):
        text = path.read_text('utf8')
        if str(original) in text:
            path.write_text(text.replace(str(original), str(job)), 'utf8')
    # Keep the existing geometry digest and arm observations, remove the
    # optional .combined.json reader and every call that applies a pose.
    adapter = src/'Combined.cs'
    text = adapter.read_text('utf8')
    text = text[:text.index('        track=null;')]+'    }\n'+text[text.index('    WorldArm ReadArm()'):]
    text = text[:text.index('    void CombinedPose(')]+text[text.index('    string Geometry('):]
    adapter.write_text(text, 'utf8')
    replace(src/'ReadbackProbe.cs', 'CombinedPose(frame,cue);', '')
    surface = src/'HandSurface.cs'
    replace(surface, 'using(var file=new BinaryWriter(File.Open(path+".bin",FileMode.CreateNew)))', '')
    replace(surface, 'state.geometry=Geometry(t,Emit,file);', 'state.geometry=Geometry(t,Emit);')
    replace(surface, 'var row=Seek(t,prop,cue);', 'var row=Seek(t,prop,cue); CaptureAngle(path,t,false);')
    replace(surface, 'var row=Seek(test.ticks[i],prop,cue);',
            'var row=Seek(test.ticks[i],prop,cue); CaptureAngle(path,test.ticks[i],true);')
    rsp = (original/'build.rsp').read_text('utf8').replace(str(original), str(job))
    require(str(original) not in rsp and '-out:"'+str(job/ASSEMBLY)+'"' in rsp and
            all(str(job) in line for line in rsp.splitlines() if line.strip().startswith(('-out:', '-r:', '"'))),
            'Unsafe compilation target')
    (job/'build.rsp').write_text(rsp+'\n"'+str(src/'World.cs')+'"\n', 'utf8')
    execute([unity/'NetCoreRuntime/dotnet.exe', unity/'DotNetSdkRoslyn/csc.dll', '-noconfig', '@build.rsp'],
            job, job/'build.log')
    save(job/'build.json', dict(original=original.name, originalAssembly=sha(original/ASSEMBLY),
                                assembly=sha(job/ASSEMBLY), world=sha(src/'World.cs'), capture=sha(HERE/'capture.py')))


def run(root, unity):
    from ctypes import windll, byref, c_size_t
    # Children inherit this process's single logical CPU.
    kernel = windll.kernel32
    mask, system = c_size_t(), c_size_t()
    proc = c_size_t(-1)
    require(kernel.GetProcessAffinityMask(proc, byref(mask), byref(system)), 'CPU affinity')
    require(kernel.SetProcessAffinityMask(proc, c_size_t(mask.value & -mask.value)), 'Single CPU')
    original = root/'combined/private-wapinqvd'
    rows = list(fixtures(root))
    area = root/'anglecapture'
    area.mkdir(exist_ok=True)
    require(sum(p.stat().st_size for p in area.rglob('*') if p.is_file()) < 500_000_000,
            'Space budget reached. Use verify.py on the existing capture.')
    job = Path(tempfile.mkdtemp(dir=area, prefix='run-'))
    print(job, flush=True)
    for sub in ['cache', 'tmp', 'appdata', 'localappdata', 'dist']:
        (job/sub).mkdir()
    os.environ.update(TEMP=str(job/'tmp'), TMP=str(job/'tmp'), MAP_DIST=str(job/'dist'),
                      APPDATA=str(job/'appdata'), LOCALAPPDATA=str(job/'localappdata'),
                      DOTNET_CLI_HOME=str(job), DOTNET_PROCESSOR_COUNT='1',
                      DOTNET_CLI_TELEMETRY_OPTOUT='1', CUDA_VISIBLE_DEVICES='-1',
                      DIRECTOR_CPU_READBACK=str(job))
    build(original, job, unity)
    jobs = []
    for label, audit, mesh, package in rows:
        dest = job/package.name
        shutil.copyfile(package, dest)
        shutil.copyfile(mesh/(label+'.plan.json'), job/(label+'.plan.json'))
        jobs.append(dict(label=label, file=str(dest), surfaces=True))
    save(job/'input.json', dict(jobs=jobs))
    start = time.monotonic()
    exe = job/'player/DirectorStudio.exe'
    execute([exe, '-batchmode', '-nographics', '-disable-gpu-skinning', '-noaudio',
             '-job-worker-count', '1', '-logFile', job/'player.log'], exe.parent, job/'stdout.log')
    log = (job/'player.log').read_text('utf8', errors='replace')
    require('NullGfxDevice' in log and 'READBACK_COMPLETE' in log and
            log.count('WORLD_REVERSE_OK') == len(rows) and not list(job.glob('*.combined.json')), 'Player log')
    save(job/'capture.json', dict(seconds=time.monotonic()-start, jobs=len(rows), playerLog=sha(job/'player.log')))
    print('Captured', job, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', type=Path, default=DEFAULT)
    parser.add_argument('--unity', type=Path, default=Path('D:/ProgramFiles/Unity6.2/Editor/Data'))
    args = parser.parse_args()
    run(args.project.resolve(strict=True), args.unity.resolve(strict=True))
