"""Apply SaveGuard to a fresh guarded source tree. The smoke build never starts Unity."""
from hashlib import sha256
from pathlib import Path
import argparse
import importlib.util
import json
import os
import re
import subprocess
import tempfile

PROJECT = Path(__file__).resolve().parents[1]
DEFAULT = Path.home() / 'Documents/ZaojingReview/CinePhysics-1213/core/project'
UNITY = Path('D:/ProgramFiles/Unity6.2/Editor/Data')
ADAPTER = PROJECT/'saveguard/integrate.py'


def digest(path):
    with path.open('rb') as f:
        h = sha256()
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
        return h.hexdigest()


def require(ok, what):
    if not ok:
        raise ValueError(str(what))


def install_guard(src):
    """After bridge.install and guard.protect, return the extra C# compiler input."""
    src = Path(src).resolve(strict=True)
    host, linked = src/'Runtime/DirectorApp.cs', src/'LinkedArm.cs'
    target = src/'SaveGuard.cs'
    require(src.name == 'sources' and not (src.parent/'adapter.json').exists(),
            'Use the fresh private sources before publishing adapter.json')
    require(not target.exists(), 'SaveGuard already installed')
    for path in (host, linked):
        require(path.resolve(strict=True) == path and path.stat().st_nlink == 1, 'Use a regular private copy')
    # Do not import bundle/player.py here. Importing it changes TEMP and creates a run directory.
    spec = importlib.util.spec_from_file_location('private_saveguard', ADAPTER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    a, b = module.adapt(host.read_text('utf8'), linked.read_text('utf8'))
    require(a.count('SaveGuard.RequireOrdinary(path,packed,ProjectPackage.CheckName)') == 1, 'Missing save hook')
    require(b.count('SaveGuard.HasTopLevelArm(json)') == 1 and
            'ApprovedArm.Find(' in b and 'Hash(raw)==h.sha' in b, 'Missing or incomplete track check')
    with target.open('xb') as f:
        f.write(module.SOURCE.read_bytes())
    host.write_text(a, 'utf8')
    linked.write_text(b, 'utf8')
    return target


def compile_private(host, area, unity=UNITY):
    """Compile from an existing guarded bundle build. All writes stay in one new area subdirectory."""
    host, unity = Path(host).resolve(strict=True), Path(unity).resolve(strict=True)
    area = Path(area).resolve()
    require(not area.is_relative_to(host), 'Output must be outside the existing build')
    source = host/'sources'
    managed = host/'player/DirectorStudio_Data/Managed'
    original = managed/'Assembly-CSharp.dll'
    meta = json.loads((host/'adapter.json').read_bytes())
    require(digest(original) == meta['assembly'], 'Original assembly differs from build record')
    for name in ['LinkedArm.cs', 'bridge.py', 'History.cs']:
        require(digest(PROJECT/'bundle'/name) == meta['files'][name], name)
    require(meta['guard'] == digest(PROJECT/'resave/guard.py'), 'Expected resave.guard.protect')
    if meta.get('world'):
        require(meta['world'] == digest(PROJECT/'anglecapture/World.cs'), 'World.cs')
    if meta.get('deltas'):
        require(meta['deltas'] == digest(PROJECT/'resave/Delta.cs'), 'Delta.cs')
    area.mkdir(exist_ok=True, parents=True)
    job = Path(tempfile.mkdtemp(prefix='compile-', dir=area))
    print(job, flush=True)
    for name in ['cache', 'tmp', 'dist', 'app', 'local']:
        (job/name).mkdir()
    dest = job/'Assembly-CSharp.dll'
    src = job/'sources'
    flags = {'-nologo','-nostdlib+','-target:library','-langversion:9','-optimize+','-parallel-'}
    lines, refs, sources, outputs = [], [], {}, 0
    old_rsp = host/'build.rsp'
    rsp_hash = digest(old_rsp)
    for raw in old_rsp.read_text('utf-8-sig').splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith('-out:'):
            require(line == '-out:"'+str(original)+'"', 'Unexpected original target')
            outputs += 1
            line = '-out:"'+str(dest)+'"'
        elif line.startswith('-r:"') and line.endswith('"'):
            ref = Path(line[4:-1]).resolve(strict=True)
            require(ref.parent == managed and ref.suffix == '.dll' and ref != original, ref)
            refs.append(ref)
        elif line.startswith('"') and line.endswith('"'):
            initial = Path(line[1:-1]).resolve(strict=True)
            require(initial.is_relative_to(source) and initial.suffix == '.cs' and initial not in sources, initial)
            sources[initial] = digest(initial)
            copy = src/initial.relative_to(source)
            copy.parent.mkdir(exist_ok=True, parents=True)
            code = initial.read_text('utf8').replace(str(host), str(job))
            with copy.open('x', encoding='utf8') as f:
                f.write(code)
            line = '"'+str(copy)+'"'
        else:
            require(line in flags or re.fullmatch(r'-define:[A-Za-z0-9_;]+', line), 'Unexpected compiler option')
        lines.append(line)
    require(outputs == 1 and refs and set(flags).issubset(lines), 'Incomplete response file')
    extra = install_guard(src)
    lines.append('"'+str(extra)+'"')
    (job/'build.rsp').write_text('\n'.join(lines)+'\n', 'utf8')
    env = dict(os.environ, TEMP=str(job/'tmp'), TMP=str(job/'tmp'), MAP_DIST=str(job/'dist'),
               APPDATA=str(job/'app'), LOCALAPPDATA=str(job/'local'), DOTNET_CLI_HOME=str(job),
               DOTNET_PROCESSOR_COUNT='1', DOTNET_CLI_TELEMETRY_OPTOUT='1', CUDA_VISIBLE_DEVICES='-1')
    args = [unity/'NetCoreRuntime/dotnet.exe', unity/'DotNetSdkRoslyn/csc.dll',
            '-noconfig', '-preferreduilang:en-US', '@build.rsp']
    with (job/'build.log').open('xb') as log:
        result = subprocess.run(args, cwd=job, env=env, stdout=log, stderr=subprocess.STDOUT,
                                timeout=300, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    text = (job/'build.log').read_text('utf8', errors='replace')
    errors = re.findall(r'\berror CS\d+', text)
    warnings = re.findall(r'\bwarning (CS\d+)', text)
    require(result.returncode == 0 and not errors and dest.is_file(), job/'build.log')
    require(digest(original) == meta['assembly'] and digest(old_rsp) == rsp_hash and
            all(digest(k)==v for k,v in sources.items()), 'Original source or binary changed during build')
    record = dict(host=host.name, oldAssembly=meta['assembly'], oldResponse=rsp_hash,
                  originalBuilder=meta['files']['player.py'], localBuilder=digest(PROJECT/'bundle/player.py'),
                  sourceCount=len(sources)+1, references=len(refs), assembly=digest(dest),
                  guard=digest(extra), adapter=digest(ADAPTER), builder=digest(Path(__file__)),
                  approved=(src/'LinkedArm.cs').read_text('utf8').count('if(m=='),
                  response=digest(job/'build.rsp'), log=digest(job/'build.log'),
                  returnCode=result.returncode, errors=len(errors), warnings=len(warnings),
                  warningKinds={key:warnings.count(key) for key in sorted(set(warnings))},
                  newFilesWarnings=[line for line in text.splitlines() if 'SaveGuard.cs(' in line],
                  originalUnchanged=True)
    with (job/'result.json').open('x', encoding='utf8') as f:
        json.dump(record, f, indent=2, ensure_ascii=False)
    return dest


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--root', type=Path, default=DEFAULT)
    p.add_argument('--host', type=Path)
    p.add_argument('--unity', type=Path, default=UNITY)
    args = p.parse_args()
    dll = compile_private(args.host or args.root/'ease/host-aez1mz3t', args.root/'safebridge', args.unity)
    print((dll.parent/'result.json').read_text('utf8'))
