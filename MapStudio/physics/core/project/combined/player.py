"""Read only frozen private Player inputs. Recompile a new local adapter in an isolated copy."""
from pathlib import Path
import json,hashlib,shutil,subprocess,sys,os,tempfile,zipfile,time
HERE=Path(__file__).resolve().parent
BASE=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
AREA=BASE/'combined'
FROZEN=BASE/'gripcheck/engine-k7wp7wih'
PLAYER=BASE/'landing/player-IRtCEI'
UNITY=Path('D:/ProgramFiles/Unity6.2/Editor/Data')
AREA.mkdir(exist_ok=True)
os.environ.update(TMP=str(AREA),TEMP=str(AREA),MAP_DIST=str(AREA),DOTNET_PROCESSOR_COUNT='1',
    DOTNET_CLI_HOME=str(AREA),DOTNET_CLI_TELEMETRY_OPTOUT='1',CUDA_VISIBLE_DEVICES='-1',
    OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_NUM_THREADS='1',PYTHONDONTWRITEBYTECODE='1')
def local(name):
    p=(AREA/name).resolve(strict=True)
    if p.parent!=AREA or not p.is_dir():raise ValueError('Choose a private combined run')
    return p
def fresh(prefix):
    p=Path(tempfile.mkdtemp(prefix=prefix+'-',dir=AREA))
    print(p,flush=True)
    return p
def read(file):return json.loads(file.read_text('utf-8-sig'))
def write(file,data):
    with file.open('x',encoding='utf8') as f:json.dump(data,f,ensure_ascii=False,allow_nan=False)
def digest(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def command(args,cwd,log):
    with log.open('xb') as f:
        result=subprocess.run(args,cwd=cwd,timeout=900,stdout=f,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:raise RuntimeError(str(log))
def patch(p,old,new):
    code=p.read_text('utf8')
    assert code.count(old)==1,old
    p.write_text(code.replace(old,new),'utf8')
def build(world=False):
    job=fresh('private')
    frozen=read(FROZEN/'version.json')
    for filename,key in [('ReadbackProbe.cs','router'),('HandSurface.cs','source'),('Pads.cs','pads'),('Release.cs','release')]:
        assert digest(FROZEN/'sources'/filename)==frozen[key]
    for name in ['sources','player']:shutil.copytree(FROZEN/name,job/name)
    (job/'cache').mkdir()
    for file in (job/'sources').rglob('*.cs'):
        text=file.read_text('utf8')
        if str(FROZEN) in text:file.write_text(text.replace(str(FROZEN),str(job)),'utf8')
    shutil.copyfile(HERE/'Combined.cs',job/'sources/Combined.cs')
    patch(job/'sources/ReadbackProbe.cs','ApplyRelease(frame);','CombinedPose(frame,cue);')
    hand=job/'sources/HandSurface.cs'
    patch(hand,'PrepareRelease(cue,job);','BindCombined(cue,job);')
    patch(hand,'public Row row;','public Row row;public WorldArm arm;public string geometry;')
    text=hand.read_text('utf8')
    a=text.index('file.Write(t);')
    b=text.index('PropGeometry(file,root);',a)+len('PropGeometry(file,root);')
    hand.write_text(text[:a]+'''state.arm=ReadArm();
        state.geometry=Geometry(t,Emit,file);'''+text[b:],'utf8')
    patch(hand,'using(var file=new BinaryWriter','''void Emit(BinaryWriter output){
        foreach(var (id,side) in monitored)Near(output,skins[id+side],default,true);
        PropGeometry(output,root);
    }
    using(var file=new BinaryWriter''')
    patch(hand,'var capture=report.states[offset+i];','''var capture=report.states[offset+i];
       if(JsonUtility.ToJson(capture.arm)!=JsonUtility.ToJson(ReadArm()) || capture.geometry!=Geometry(test.ticks[i],Emit))
         throw new InvalidDataException("Rewind changed arm or geometry at "+test.ticks[i]);''')
    rsp=(FROZEN/'build.rsp').read_text('utf8').replace(str(FROZEN),str(job))
    assert str(job/'player') in rsp and str(FROZEN) not in rsp
    assert all(str(job) in line for line in rsp.splitlines() if line.strip().startswith(('-out:','-r:','"')))
    rsp+='\n"'+str(job/'sources/Combined.cs')+'"\n'
    if world:
        shutil.copyfile(HERE/'WorldDigits.cs',job/'sources/WorldDigits.cs')
        rsp+='"'+str(job/'sources/WorldDigits.cs')+'"\n'
        patch(hand,'using(var file=new BinaryWriter(File.Open(path+".bin",FileMode.CreateNew)))','var points=new HandPoints();')
        patch(hand,'state.geometry=Geometry(t,Emit,file);','''state.geometry=Geometry(t,Emit);
        points.frames.Add(fingerRig.WorldJoints(t));''')
        patch(hand,'var capture=report.states[offset+i];','''var capture=report.states[offset+i];
       if(JsonUtility.ToJson(points.frames[offset+i])!=JsonUtility.ToJson(fingerRig.WorldJoints(test.ticks[i])))
           throw new InvalidDataException("Rewind changed finger positions");''')
        patch(hand,'File.WriteAllText(path+".states.json",','''File.WriteAllText(path+".native.json",JsonUtility.ToJson(points));
            File.WriteAllText(path+".states.json",''')
    (job/'build.rsp').write_text(rsp,'utf8')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    meta=dict(frozen=frozen,adapter=digest(HERE/'Combined.cs'),
      assembly=digest(job/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'))
    if world:meta['world']=digest(HERE/'WorldDigits.cs')
    write(job/'binding.json',meta)
    return job

def run(engine,mode,tracks=None):
    if mode not in ['before','both','undo']:raise ValueError('Unknown run')
    assert (mode=='both')==(tracks is not None)
    binding=read(engine/'binding.json')
    assert digest(engine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')==binding['assembly']
    if 'world' in binding:assert mode=='both'
    out=fresh('digits' if 'world' in binding else mode)
    jobs=[]
    sources=[]
    started=time.monotonic()
    for item in read(PLAYER/'report.json'):
        label=str(item['i'])
        assert label.isdigit()
        file=PLAYER/(label+'-landing.directorpack')
        target=out/(label+'.directorpack')
        shutil.copyfile(file,target)
        assert digest(target)==item['copy']==digest(file)
        with zipfile.ZipFile(target) as z:doc=json.loads(z.read('project.director'))
        cue,=doc['handoffs']
        assert [a['id'] for a in doc['actors']]==[cue['giver'],cue['receiver']]
        assert doc['duration']==item['frames']
        trial=dict(actor=cue['giver'],side=cue['giverHand'],tag='review',ticks=list(range(doc['duration'])))
        write(out/(label+'.plan.json'),dict(trials=[trial]))
        trackSha=None
        if tracks:
            origin=tracks/(label+'.combined.json')
            trackSha=digest(origin)
            meta=read(tracks/'report.json')[label]
            assert trackSha==meta['track'] and meta['copy']==item['copy']
            assert read(origin)['copy']==item['copy']
            shutil.copyfile(origin,out/origin.name)
        jobs.append(dict(label=label,file=str(target),surfaces=True,append=tracks is not None))
        sources.append(dict(id=label,copy=item['copy'],track=trackSha))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    exe=engine/'player/DirectorStudio.exe'
    command([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
       '-logFile',out/'player.log'],exe.parent,out/'stdout.log')
    log=(out/'player.log').read_text('utf8',errors='replace')
    assert 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log
    for source in sources:
        name=source['id']
        assert digest(out/(name+'.directorpack'))==source['copy']
        source.update(states=digest(out/(name+'.states.json')))
        if 'world' in binding:source.update(native=digest(out/(name+'.native.json')))
        else:source.update(vertices=digest(out/(name+'.bin')))
    write(out/'run.json',dict(mode=mode,inputs=sources,engine=engine.name,binding=binding,tracks=tracks.name if tracks else None,
        nullGfx=True,rewindGeometry=True,seconds=time.monotonic()-started))
    return out
if __name__=='__main__':
    mode=sys.argv[1]
    engine=local(sys.argv[2]) if len(sys.argv)>2 else build()
    run(engine,mode,local(sys.argv[3]) if len(sys.argv)>3 else None)
