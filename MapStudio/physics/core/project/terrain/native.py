"""Use an isolated CPU player to import, edit, undo, save and reopen SDK shots."""
import os, sys, shutil, tempfile, time, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent/'bundle'))
from player import HOME, COMBINED, UNITY, sha, read, write, execute, local

AREA = HOME/'terrain'
AREA.mkdir(exist_ok=True)
os.environ.update(TEMP=str(AREA), TMP=str(AREA), MAP_DIST=str(AREA), DOTNET_CLI_HOME=str(AREA))
DLL = 'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'
BASE = COMBINED/'private-wapinqvd'


def fresh(prefix):
    p = Path(tempfile.mkdtemp(prefix=prefix+'-', dir=AREA))
    print(p, flush=True)
    return p


def clone():
    if sha(BASE/DLL) != read(BASE/'binding.json')['assembly']:
        raise ValueError('Base assembly changed')
    host = fresh('host')
    shutil.copytree(BASE/'player', host/'player')
    (host/'cache').mkdir()
    write(host/'clone.json', dict(base=BASE.name, host=host.name, initial=sha(host/DLL)))
    return host


def compile_host(host):
    info = read(host/'clone.json')
    if host.parent != AREA or info['host'] != host.name or info['base'] != BASE.name:
        raise ValueError('Invalid private host')
    work = fresh('compile')
    src = work/'sources'
    shutil.copytree(BASE/'sources', src)
    for f in src.rglob('*.cs'):
        text = f.read_text('utf8')
        if f.name == 'ReadbackProbe.cs':
            text = text[:text.index('    IEnumerator Run()')] + text[text.index('    IEnumerator Start()'):]
        f.write_text(text.replace(str(BASE), str(host)), 'utf8')
    extra = src/'TerrainProbe.cs'
    shutil.copyfile(HERE/extra.name, extra)
    rsp = (BASE/'build.rsp').read_text('utf8')
    rsp = rsp.replace(str(BASE/'player'), str(host/'player')).replace(str(BASE), str(work))
    if '-out:"'+str(host/DLL)+'"' not in rsp or str(BASE) in rsp:
        raise ValueError('Compiler output is not private')
    (work/'build.rsp').write_text(rsp+'\n"'+str(extra)+'"\n', 'utf8')
    execute([UNITY/'NetCoreRuntime/dotnet.exe', UNITY/'DotNetSdkRoslyn/csc.dll',
             '-noconfig', '@build.rsp'], work, work/'build.log')
    return dict(host=host.name, compile=work.name, assembly=sha(host/DLL), probe=sha(extra))


def fixtures(build, labels):
    manifest = read(build/'report.json')
    jobs = []
    for row in manifest:
        label = row['label']
        if labels and label not in labels:
            continue
        if not re.fullmatch(r'\d+-(before|after)', label):
            raise ValueError(label)
        for suffix, key in [('.directorpack','pack'),('.plan.json','plan'),('.surface.bin','surface')]:
            if sha(build/(label+suffix)) != row[key]:
                raise ValueError(label+' '+key)
        source = (HOME.parent/row.get('file','grade/portui/run-BkltDR/'+label+'.take.json')).resolve(strict=True)
        if not source.is_relative_to(HOME.parent/'grade') or sha(source) != row['digest']:
            raise ValueError('Editor export changed')
        jobs.append(dict(file=str(build/(label+'.directorpack')), prop=str(build/label), label=label))
    if not jobs or labels and set(labels) != {j['label'] for j in jobs}:
        raise ValueError('Unknown shot')
    return jobs


def run(build, host, labels):
    jobs = fixtures(build, labels)
    meta = compile_host(host)
    out = fresh('play')
    write(out/'input.json', dict(jobs=jobs))
    start = time.monotonic()
    os.environ['DIRECTOR_CPU_READBACK'] = str(out)
    exe = host/'player/DirectorStudio.exe'
    execute([exe, '-batchmode', '-nographics', '-disable-gpu-skinning', '-noaudio',
             '-job-worker-count', '1', '-logFile', out/'player.log'], exe.parent, out/'stdout.log')
    log = (out/'player.log').read_text('utf8', errors='replace')
    if 'NullGfxDevice' not in log or 'READBACK_COMPLETE' not in log or fixtures(build, labels) != jobs:
        raise ValueError('Incomplete run')
    reports = []
    for job in jobs:
        label = job['label']
        result = read(out/(label+'.json'))
        result.pop('parts')
        result.update(label=label, saved=sha(out/(label+'.directorpack')), geometry=sha(out/(label+'.bin')))
        reports.append(result)
        print(label, str(result)[:280])
    write(out/'run.json', dict(build=build.name, seconds=time.monotonic()-start, meta=meta, reports=reports))


if __name__ == '__main__':
    if sys.argv[1] == 'clone':
        clone()
    else:
        run(local(AREA, sys.argv[1]), local(AREA, sys.argv[2]), sys.argv[3:])
