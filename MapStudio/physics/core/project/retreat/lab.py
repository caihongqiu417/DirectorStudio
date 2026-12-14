"""Single-worker native readback. The approved starting packages stay read-only."""
from pathlib import Path
import hashlib, json, os, shutil, subprocess, sys, tempfile, time, zipfile
BASE=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
AREA=BASE/'retreat'
AREA.mkdir(exist_ok=True)
HANDLE=BASE/'handle'
ENGINE=HANDLE/'engine-2ezgsx0x'
PROBE=HANDLE/'control-djg0pnjb'
UNITY=Path('D:/ProgramFiles/Unity6.2/Editor/Data')
TOOLS=BASE/'gripcheck/surface-qwmolubf'
REFERENCE={'0':('copy-EfARAE','audit-qw1otwbf'),'1':('copy-f5VPzp','audit-yl7h4_mg')}
os.environ.update(TMP=str(AREA),TEMP=str(AREA),MAP_DIST=str(AREA),DOTNET_PROCESSOR_COUNT='1',
  DOTNET_CLI_HOME=str(AREA),DOTNET_CLI_TELEMETRY_OPTOUT='1',CUDA_VISIBLE_DEVICES='-1',
  OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_NUM_THREADS='1',PYTHONDONTWRITEBYTECODE='1')

def fresh(prefix):
    folder=Path(tempfile.mkdtemp(prefix=prefix+'-',dir=AREA))
    print(folder,flush=True)
    return folder

def local(name):
    folder=(AREA/name).resolve(strict=True)
    if folder.parent!=AREA or not folder.is_dir():raise ValueError(name)
    return folder

def read(file):return json.loads(file.read_text('utf-8-sig'))
def write(file,data):
    with file.open('x',encoding='utf8') as f:json.dump(data,f,ensure_ascii=False,allow_nan=False)
def sha(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def document(package):
    with zipfile.ZipFile(package) as z:
        items={f:hashlib.sha256(z.read(f)).hexdigest() for f in z.namelist() if f!='package.sha256'}
        expected={f:s for s,f in (v.split('  ',1) for v in z.read('package.sha256').decode('utf-8-sig').splitlines())}
        assert items==expected
        return json.loads(z.read('project.director'))
def baseline(k):
    folder,audit=REFERENCE[k]
    archive=HANDLE/folder/(k+'.directorpack')
    record=read(HANDLE/audit/(k+'.json'))
    assert record['clear'] and not record['flags'] and record['copy']==sha(archive)
    source=read(HANDLE/folder/'report.json')[k]
    assert source['copy']==record['copy'] and source['source']==record['source']
    return archive,record,document(archive)
def cmd(args,cwd,output):
    with output.open('xb') as f:
        code=subprocess.run(args,cwd=cwd,stdout=f,stderr=subprocess.STDOUT,timeout=1200,
            creationflags=subprocess.CREATE_NO_WINDOW|subprocess.BELOW_NORMAL_PRIORITY_CLASS).returncode
    if code:raise RuntimeError(output)
def build():
    # The frozen runtime stores media cache paths in the assembly. Recompile
    # the same readback sources once, directing those paths to this copy only.
    folder=fresh('private')
    ref=read(PROBE/'binding.json')
    assembly=Path('player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')
    assert sha(ENGINE/assembly)==ref['prior'] and sha(PROBE/'NativeScan.cs')==ref['scan']
    for sub in ['player','sources']:shutil.copytree(ENGINE/sub,folder/sub)
    (folder/'cache').mkdir()
    for f in (folder/'sources').rglob('*.cs'):
        text=f.read_text('utf8')
        if str(ENGINE) in text:f.write_text(text.replace(str(ENGINE),str(folder)),'utf8')
    shutil.copyfile(PROBE/'NativeScan.cs',folder/'sources/NativeScan.cs')
    rsp=(PROBE/'build.rsp').read_text('utf8').replace(str(PROBE/'NativeScan.cs'),str(folder/'sources/NativeScan.cs'))
    rsp=rsp.replace(str(PROBE/'Assembly-CSharp.dll'),str(folder/assembly)).replace(str(ENGINE),str(folder))
    assert str(folder/assembly) in rsp and str(HANDLE) not in rsp
    assert all(str(folder) in line for line in rsp.splitlines() if line.strip().startswith(('-out:','-r:','"')))
    (folder/'build.rsp').write_text(rsp,'utf8')
    cmd([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],folder,folder/'build.log')
    write(folder/'binding.json',dict(assembly=sha(folder/assembly),frozen=ref))
    return folder

def run(machine,plans,mode,copy=None):
    capture=mode=='mesh'
    assert capture==(copy is not None)
    out=fresh(mode)
    meta=read(machine/'binding.json')
    assert sha(machine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')==meta['assembly']
    start=time.monotonic()
    jobs=[]
    inputs={}
    for k in REFERENCE:
        archive,base,doc=baseline(k)
        if k not in plans:
            if not jobs and capture:
                label='warm'+k
                source=out/(label+'.directorpack')
                shutil.copyfile(archive,source)
                write(out/(label+'.plan.json'),dict(trials=[]))
                jobs.append(dict(file=str(source),windows=True,label=label))
            continue
        if copy:
            identity=read(copy/'report.json')[k]
            assert identity['source']==base['copy']
            archive=copy/(k+'.directorpack')
            assert sha(archive)==identity['copy']
        file=out/(k+'.directorpack')
        shutil.copyfile(archive,file)
        assert sha(archive)==sha(file)
        document(file)
        write(out/(k+'.plan.json'),dict(trials=plans[k]))
        jobs.append(dict(file=str(file),label=k,surfaces=capture,windows=not capture))
        inputs[k]=dict(source=base['copy'],copy=sha(file),plan=sha(out/(k+'.plan.json')))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    cli=machine/'player/DirectorStudio.exe'
    cmd([cli,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
       '-logFile',out/'player.log'],cli.parent,out/'stdout.log')
    log=(out/'player.log').read_text('utf8',errors='replace')
    assert 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log
    for k,v in inputs.items():
        assert v['copy']==sha(out/(k+'.directorpack'))
        if capture:v.update(states=sha(out/(k+'.states.json')),vertices=sha(out/(k+'.bin')))
        else:v['steps']=sha(out/(k+'.steps.jsonl'))
    write(out/'run.json',dict(inputs=inputs,mode=mode,assembly=meta['assembly'],nullGfx=True,
        seconds=time.monotonic()-start,engine=machine.name))
    print('elapsed',time.monotonic()-start,flush=True)
    return out

def key(cue,start,peak,end,offsets,label):
    tag=hashlib.sha256(json.dumps([cue['id'],label,start,end,peak,offsets]).encode()).hexdigest()[:32]
    joints=[dict(joint=cue['receiverHand']+name,degrees=dict(zip('xyz',values)),
        delayFrames=0,curve=[]) for name,values in offsets.items()]
    return dict(id=tag,name='接收退手',start=start,fadeIn=peak-start,hold=1,fadeOut=end-peak,weight=1,joints=joints)

JOINTS=['Shoulder','UpperArm','Forearm','Hand']
def perturb(d,delta=2):
    cue,=d['handoffs']
    start,end=cue['frame'],cue['carryEnd']-1
    ticks=list(range(start,end+1))
    tests=[dict(tag='raw',keys=[],other=[],ticks=ticks)]
    for name in JOINTS:
        for j in range(3):
            for sign in [-1,1]:
                angles=[0,0,0]
                angles[j]=delta*sign
                tag=name+str(j)+str(sign)
                control=key(cue,start,start+1,end,{name:angles},tag)
                control.update(hold=end-start-1,fadeOut=1)
                tests.append(dict(tag=tag,keys=[],other=[control],ticks=ticks))
    return tests
if __name__=='__main__':
    engine=local(sys.argv[1]) if len(sys.argv)>1 else build()
    run(engine,{k:perturb(baseline(k)[2]) for k in REFERENCE},'sample')
