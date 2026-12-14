"""Run the isolated native controls. Test inputs are originals or freshly approved local copies."""
from pathlib import Path
import hashlib, shutil, tempfile, os, subprocess, json, zipfile, time, sys, math
HERE=Path(__file__).resolve().parent
ROOT=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
AREA=ROOT/'handle'
AREA.mkdir(exist_ok=True)
SOURCE=ROOT/'landing/player-IRtCEI'
FROZEN=ROOT/'combined/private-wapinqvd'
UNITY=Path('D:/ProgramFiles/Unity6.2/Editor/Data')
os.environ.update(TEMP=str(AREA),TMP=str(AREA),DOTNET_PROCESSOR_COUNT='1',MAP_DIST=str(AREA),
    DOTNET_CLI_HOME=str(AREA),DOTNET_CLI_TELEMETRY_OPTOUT='1',CUDA_VISIBLE_DEVICES='-1',
    OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_NUM_THREADS='1',PYTHONDONTWRITEBYTECODE='1')
def fresh(prefix):
    p=Path(tempfile.mkdtemp(prefix=prefix+'-',dir=AREA))
    print(p,flush=True)
    return p
def read(file):return json.loads(file.read_text('utf-8-sig'))
def write(path,data):
    with path.open('x',encoding='utf8') as f:json.dump(data,f,ensure_ascii=False,allow_nan=False)
def doc(pack):
    with zipfile.ZipFile(pack) as z:
        files={k:z.read(k) for k in z.namelist() if k!='package.sha256'}
        actual={k:hashlib.sha256(v).hexdigest() for k,v in files.items()}
        expected={k:v for v,k in (s.split('  ',1) for s in z.read('package.sha256').decode('utf-8-sig').splitlines() if s)}
        assert expected==actual
        return json.loads(files['project.director'])
def digest(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def local(name):
    d=(AREA/name).resolve(strict=True)
    assert d.parent==AREA and d.is_dir()
    return d
def command(args,cwd,log):
    with log.open('xb') as f:
        proc=subprocess.run(args,cwd=cwd,stdout=f,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW,timeout=1500)
    if proc.returncode:raise RuntimeError(log)
def engine():
    job=fresh('engine')
    meta=read(FROZEN/'binding.json')
    target=Path('player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')
    assert digest(FROZEN/target)==meta['assembly']
    assert digest(FROZEN/'sources/Combined.cs')==meta['adapter']
    for name in ['sources','player']:shutil.copytree(FROZEN/name,job/name)
    (job/'cache').mkdir()
    for file in (job/'sources').rglob('*.cs'):
        code=file.read_text('utf8')
        if str(FROZEN) in code:file.write_text(code.replace(str(FROZEN),str(job)),'utf8')
    src=job/'sources'
    hook=src/'ReadbackProbe.cs'
    before='if(job.controls){TailPose(job);continue;}'
    code=hook.read_text('utf8')
    assert code.count(before)==1
    hook.write_text(code.replace(before,'if(job.windows){NativeScan(job);continue;}'+before),'utf8')
    shutil.copyfile(HERE/'NativeScan.cs',src/'NativeScan.cs')
    rsp=(FROZEN/'build.rsp').read_text('utf8').replace(str(FROZEN),str(job))
    assert str(job/'player') in rsp and str(FROZEN) not in rsp
    assert all(str(job) in s for s in rsp.splitlines() if s.strip().startswith(('-out:','-r:','"')))
    (job/'build.rsp').write_text(rsp+'\n"'+str(src/'NativeScan.cs')+'"\n','utf8')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'binding.json',dict(base=meta,scan=digest(src/'NativeScan.cs'),assembly=digest(job/target)))
    return job
def run(machine,plans,kind='scan',inputs=None,warmup=False):
    assert digest(machine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')==read(machine/'binding.json')['assembly']
    out=fresh(kind)
    jobs=[]
    start=time.monotonic()
    sources={}
    for spec in read(SOURCE/'report.json'):
        i=str(spec['i'])
        if i not in plans:
            if warmup and not jobs:
                source=SOURCE/(i+'-landing.directorpack')
                assert digest(source)==spec['copy']
                target=out/('warm'+i+'.directorpack')
                shutil.copyfile(source,target)
                doc(target)
                write(out/('warm'+i+'.plan.json'),dict(trials=[]))
                jobs.append(dict(label='warm'+i,file=str(target),windows=True))
            continue
        input=SOURCE/(i+'-landing.directorpack')
        assert digest(input)==spec['copy']
        if inputs:
            record=read(inputs/'report.json')[i]
            assert record['source']==spec['copy']
            input=inputs/(i+'.directorpack')
            assert digest(input)==record['copy']
        target=out/(i+'.directorpack')
        shutil.copyfile(input,target)
        assert digest(target)==digest(input)
        doc(target)
        trials=plans[i]
        write(out/(i+'.plan.json'),dict(trials=trials))
        jobs.append(dict(label=i,file=str(target),windows=kind!='mesh',surfaces=kind=='mesh'))
        sources[i]=dict(source=spec['copy'],copy=digest(target),count=len(trials),plan=digest(out/(i+'.plan.json')))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    exe=machine/'player/DirectorStudio.exe'
    command([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
        '-logFile',out/'player.log'],exe.parent,out/'stdout.log')
    log=(out/'player.log').read_text('utf8',errors='replace')
    assert 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log
    for i,record in sources.items():
        assert digest(out/(i+'.directorpack'))==record['copy']
        if kind=='mesh':
            record.update(states=digest(out/(i+'.states.json')),vertices=digest(out/(i+'.bin')))
        else:
            lines=(out/(i+'.steps.jsonl')).read_text('utf8').splitlines()
            assert len(lines)==sum(len(p['ticks']) for p in plans[i])
            record.update(states=digest(out/(i+'.steps.jsonl')))
    write(out/'run.json',dict(engine=machine.name,nullGfx=True,sources=sources,kind=kind,warmup=warmup,seconds=time.monotonic()-start))
    print('elapsed',round(time.monotonic()-start,2),flush=True)
    return out

def pose(cue,fps,offsets,radius=None):
    radius=radius or max(2,min(round(.17*fps),cue['approach'],cue['release']))
    vec=lambda row:dict(zip('xyz',row))
    joints=[dict(joint=cue['giverHand']+bone,degrees=vec(deg),curve=[],delayFrames=0) for bone,deg in offsets.items()]
    return dict(id=hashlib.sha256(json.dumps([cue['id'],offsets,radius]).encode()).hexdigest()[:32],
          name='递物腕角',start=cue['frame']-radius,fadeIn=radius,hold=1,fadeOut=radius,weight=1,joints=joints)
def basic(d):
    cue,=d['handoffs']
    prop=next(p for p in d['props'] if p['id']==cue['prop'])
    socket=next(s for s in prop['sockets'] if s['id']==cue['giverPalmSocket'])
    ticks=[cue['frame'],cue['carryEnd']-1]
    choices=[dict(tag='raw',keys=[],ticks=ticks)]
    for bone in ['Shoulder','UpperArm','Forearm','Hand']:
        for j in range(3):
            for a in [-12,12]:
                v=[0,0,0];v[j]=a
                choices.append(dict(tag=bone+'xyz'[j]+str(a),keys=[pose(cue,d['fps'],{bone:v})],ticks=ticks))
    for j in [1,2]:
        for a in [-1,1]:
            fn=dict(socket['forward'])
            fn['xyz'[j]]+=a*.25
            mag=math.hypot(*fn.values())
            choices.append(dict(tag='normal'+'xyz'[j]+str(a),keys=[],editSocket=True,
                position=socket['position'],forward={k:x/mag for k,x in fn.items()},ticks=ticks))
            pos=dict(socket['position']);pos['xyz'[j]]+=a*.006
            choices.append(dict(tag='point'+'xyz'[j]+str(a),keys=[],editSocket=True,
                position=pos,forward=socket['forward'],ticks=ticks))
    return choices
def originals():
    return {str(it['i']):doc(SOURCE/(str(it['i'])+'-landing.directorpack')) for it in read(SOURCE/'report.json')}
if __name__=='__main__':
    plans={i:basic(d) for i,d in originals().items()}
    run(local(sys.argv[1]) if len(sys.argv)>1 else engine(),plans)
