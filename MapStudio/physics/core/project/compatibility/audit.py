"""Compile one isolated CPU player and test native package resave semantics."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import tempfile
import time
import zipfile

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('private_player', HERE.parent / 'player/run.py')
player = importlib.util.module_from_spec(spec)
spec.loader.exec_module(player)


def read_pack(path):
    with zipfile.ZipFile(path) as archive:
        parts = {key:archive.read(key) for key in archive.namelist()}
    expected = {line[66:]:line[:64] for line in parts['package.sha256'].decode().splitlines()}
    actual = {k:hashlib.sha256(v).hexdigest() for k,v in parts.items() if k!='package.sha256'}
    if expected != actual:
        raise ValueError('Manifest mismatch ' + str(path))
    return parts


def variant(source, path, mode):
    parts = read_pack(source)
    doc = json.loads(parts['project.director'])
    if mode=='extended':
        h = doc['handoffs'][0]
        actor = next(a for a in doc['actors'] if a['id']==h['giver'])
        prop = next(p for p in doc['props'] if p['id']==h['prop'])
        side = h['giverHand']
        assert h['carryEnd']+6 < doc['duration']
        actor['poses'].append(dict(id='audit-local-pose', name='局部姿势测试', start=h['carryEnd']+5,
            fadeIn=0,hold=1,fadeOut=0,weight=1,joints=[
                dict(joint=side+role,degrees=dict(x=angle,y=0,z=0),delayFrames=0,curve=[])
                for role,angle in [('UpperArm',7),('Forearm',11),('Hand',20),
                                   ('IndexProximal',35),('Index1',35),('ThumbProximal',35)]
            ]))
        for obj in (doc, actor, prop, prop['motion'][-1], h, actor['poses'][-1]):
            obj['auditExtension']={'version':1,'name':'审计占位，不参与播放'}
        note={'name':'兼容性测试.txt','text':'测试附录。\n{"schema":"compatibility/1","ticks":[36,51]}\n'}
        doc['publication']['notes'].append(note)
        parts['Credits/Independent.txt']=b'This file has no matching publication note.'
    elif mode=='unknown':
        parts['Extensions/check.json']=b'{}'
    elif mode=='unused':
        parts['LookMedia/unused.img']=b'Unreferenced test attachment.'
    else:
        raise ValueError(mode)
    parts['project.director']=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode()
    parts['package.sha256']=''.join(hashlib.sha256(v).hexdigest()+'  '+k+'\n'
                                     for k,v in parts.items() if k!='package.sha256').encode()
    with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_DEFLATED) as z:
        for key,blob in parts.items():
            z.writestr(key,blob)
    read_pack(path)


def assemble(work,inputs):
    jobs=[]
    hashes={}
    for i,src in enumerate(inputs):
        base=src.resolve(strict=True)
        hashes[str(base)]=player.sha(base)
        name=str(i)+'-base'
        shutil.copyfile(base,work/(name+'.directorpack'))
        jobs.append(dict(name=name,expected=True,probe=False))
        for mode in (['extended','unknown','unused'] if i==0 else ['extended']):
            name=str(i)+'-'+mode
            variant(base,work/(name+'.directorpack'),mode)
            jobs.append(dict(name=name,expected=mode=='extended',probe=mode=='extended'))
    hashes[str(player.STOCK/'DirectorStudio_Data/Managed/Assembly-CSharp.dll')]=player.sha(
        player.STOCK/'DirectorStudio_Data/Managed/Assembly-CSharp.dll')
    player.write(work/'checksums.json',hashes)
    player.write(work/'jobs.json',dict(jobs=jobs))


def discard_extracted_duplicates(compiled,job):
    # SavePackagePath expands the two bundled actors. Only discard duplicate
    # extraction-cache entries, never the package or an input file.
    cache=compiled.resolve(strict=True).parent/'cache'
    extracted=cache/'导演片场'/'打开的作品'
    if not extracted.exists():
        return 0
    freed=0
    for directory in extracted.iterdir():
        if not directory.name.startswith(job+'-resaved-'):
            continue
        for file in (directory/'Models').glob('*.glb'):
            if not file.resolve(strict=True).is_relative_to(cache.resolve(strict=True)):
                raise ValueError('Unexpected extraction directory')
            twin=cache/'模型缓存'/file.name
            if file.stat().st_size>1_000_000 and twin.is_file() and player.sha(file)==file.stem==player.sha(twin):
                freed+=file.stat().st_size
                file.unlink()
    return freed


def launch(work,compiled,ready):
    plan=json.loads((work/'jobs.json').read_text('utf8'))
    states=[]
    recovered=0
    # One CPU process at a time. Limit scratch growth to a single expanded
    # actor pair, even while retaining all four compact exported ZIP files.
    for job in plan['jobs']:
        name=job['name']
        (work/'input.json').write_text(json.dumps({'jobs':[job]}),encoding='utf8')
        log=work/(name+'-player.log')
        player.command([compiled/'DirectorStudio.exe','-batchmode','-nographics','-disable-gpu-skinning',
                        '-noaudio','-job-worker-count','1','-logFile',log],compiled,work/(name+'-stdout.log'),420)
        text=log.read_text('utf8',errors='replace')
        if 'NullGfxDevice' not in text or 'COMPATIBILITY_COMPLETE' not in text:
            raise RuntimeError('Unexpected player output: '+str(log))
        states.extend(json.loads((work/'states.json').read_text('utf8'))['results'])
        recovered+=discard_extracted_duplicates(compiled,name)
    (work/'states.json').write_text(json.dumps({'results':states},ensure_ascii=False),encoding='utf8')
    (work/'input.json').write_text(json.dumps(plan),encoding='utf8')
    for path,sha in json.loads((work/'checksums.json').read_text('utf8')).items():
        if player.sha(Path(path))!=sha:
            raise RuntimeError('Source changed '+path)
    player.write(work/'run.json',dict(playerSeconds=time.monotonic()-ready, nullGfx=True,recovered=recovered,
        assembly=player.sha(compiled/'DirectorStudio_Data/Managed/Assembly-CSharp.dll'),
        player=player.sha(compiled/'UnityPlayer.dll'),unchanged=True,
        bytes=sum(p.stat().st_size for p in work.rglob('*') if p.is_file())))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('inputs',type=Path,nargs='+')
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    work=Path(tempfile.mkdtemp(prefix='audit-',dir=args.output.resolve()))
    print(work,flush=True)
    os.environ.update(TEMP=str(work),TMP=str(work),MAP_DIST=str(work),
        DIRECTOR_CPU_READBACK=str(work),CUDA_VISIBLE_DEVICES='-1',DOTNET_CLI_HOME=str(work),
        DOTNET_PROCESSOR_COUNT='1',DOTNET_CLI_TELEMETRY_OPTOUT='1',PYTHONDONTWRITEBYTECODE='1',
        APPDATA=str(work/'AppData'),LOCALAPPDATA=str(work/'LocalAppData'))
    if len(args.inputs)>2 or sum(p.stat().st_size for p in args.inputs)>2_000_000:
        raise RuntimeError('Use one or two small casting handoff packages')
    if sum(p.stat().st_size for p in player.STOCK.rglob('*') if p.is_file())>900_000_000:
        raise RuntimeError('Player too large for this test')
    assemble(work,args.inputs)
    # Redirect only the probe location of the existing isolated compiler.
    player.HERE=work/'probe'
    player.HERE.mkdir()
    shutil.copyfile(HERE/'ReadbackProbe.cs',player.HERE/'ReadbackProbe.cs')
    for name in ('RelaxProbe.cs','SkeletonProbe.cs'):
        (player.HERE/name).write_text('// No secondary probes.\n',encoding='utf8')
    start=time.monotonic()
    compiled=player.compile_player(work)
    ready=time.monotonic()
    print('Compiled in',round(ready-start,2),flush=True)
    launch(work,compiled,ready)
    print((work/'run.json').read_text('utf8'))


if __name__=='__main__':
    main()
