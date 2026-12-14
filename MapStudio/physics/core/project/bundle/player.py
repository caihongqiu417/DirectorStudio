"""Compile two optional partial classes in a new isolated CPU Player. Never open the shared Unity project."""
from pathlib import Path
import sys,os,tempfile,shutil,json,time,hashlib,subprocess
from bridge import install,patch

HOME=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project'
AREA=HOME/'bundle'
COMBINED=HOME/'combined'
UNITY=Path('D:/ProgramFiles/Unity6.2/Editor/Data')
HERE=Path(__file__).resolve().parent
AREA.mkdir(exist_ok=True)
os.environ.update(TEMP=str(AREA),TMP=str(AREA),MAP_DIST=str(AREA),DOTNET_CLI_HOME=str(AREA),
    DOTNET_PROCESSOR_COUNT='1',DOTNET_CLI_TELEMETRY_OPTOUT='1',CUDA_VISIBLE_DEVICES='-1')
def read(p):return json.loads(p.read_text('utf-8-sig'))
def write(p,doc):
    with p.open('x',encoding='utf8') as f:json.dump(doc,f,ensure_ascii=False,allow_nan=False,indent=2)
def sha(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def execute(args,cwd,log):
    with log.open('xb') as f:
        result=subprocess.run(args,cwd=cwd,timeout=900,stdout=f,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:raise RuntimeError(str(log))
def fresh(prefix):
    p=Path(tempfile.mkdtemp(prefix=prefix+'-',dir=AREA))
    print(p,flush=True)
    return p
def local(root,name):
    p=(root/name).resolve(strict=True)
    if p.parent!=root or not p.is_dir():raise ValueError('Private run name required')
    return p

def build(original,approved,*,capture=False,guarded=False,deltas=False):
    assert sha(original/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')==read(original/'binding.json')['assembly']
    job=fresh('host')
    for name in ['sources','player']:shutil.copytree(original/name,job/name)
    (job/'cache').mkdir()
    src=job/'sources'
    for file in src.rglob('*.cs'):
        code=file.read_text('utf8')
        if str(original) in code:file.write_text(code.replace(str(original),str(job)),'utf8')
    linked=install(src,approved)
    if guarded:
        sys.path.insert(0,str(HERE.parent/'resave'))
        from guard import protect
        protect(src)
    shutil.copyfile(HERE/'History.cs',src/'History.cs')
    # Remove the earlier probe's track reader and writer. Measure after app.Seek.
    watch=src/'Combined.cs'
    code=watch.read_text('utf8')
    code=code[:code.index('        track=null;')]+'    }\n'+code[code.index('    WorldArm ReadArm()'):]
    code=code[:code.index('    void CombinedPose(')]+code[code.index('    string Geometry('):]
    watch.write_text(code,'utf8')
    patch(src/'ReadbackProbe.cs','CombinedPose(frame,cue);','')
    patch(src/'ReadbackProbe.cs','if (previous == app.Project || string.IsNullOrEmpty(app.ProjectPath))','''if(job.controls){
                if(previous!=app.Project || !app.Status.Contains("手臂轨道或作品已改变"))throw new InvalidDataException("Unexpected acceptance: "+job.label+app.Status);
                Debug.Log("REJECTED "+job.label); continue;
            }
            if (previous == app.Project || string.IsNullOrEmpty(app.ProjectPath))''')
    patch(src/'ReadbackProbe.cs','if(job.surfaces){Early(job);continue;}',
        '''if(job.surfaces){
                Early(job);History(job);
                app.SavePackagePath(job.file);
                if(app.Packaging||!app.Status.Contains("新文件名"))throw new InvalidDataException("Source not protected");
                app.SavePath(job.file);
                if(!app.Status.Contains(".director"))throw new InvalidDataException("Invalid plain file");
                app.SavePath(local);
                if(!app.Status.Contains("新文件"))throw new InvalidDataException("Local file not protected");
                var dest=Path.Combine(folder,job.label+"-copy.directorpack");
                app.SavePackagePath(dest);
                while(app.Packaging)yield return null;
                if(!File.Exists(dest)||!app.Status.Contains("已另存联动作品"))throw new InvalidDataException(app.Status);
                previous=app.Project;
                app.OpenPackagePath(dest);
                while(app.Packaging)yield return null;
                if(previous==app.Project)throw new InvalidDataException(app.Status);
                job.label+="-again";History(job);
                continue;
            }''')
    surface=src/'HandSurface.cs'
    if capture:
        shutil.copyfile(HERE.parent/'anglecapture/World.cs',src/'World.cs')
        patch(surface,'var row=Seek(t,prop,cue);','var row=Seek(t,prop,cue); CaptureAngle(path,t,false);')
        patch(surface,'var row=Seek(test.ticks[i],prop,cue);',
            'var row=Seek(test.ticks[i],prop,cue); CaptureAngle(path,test.ticks[i],true);')
    else:
        patch(surface,'state.geometry=Geometry(t,Emit,file);','state.geometry=Geometry(t,Emit);')
        patch(surface,'using(var file=new BinaryWriter(File.Open(path+".bin",FileMode.CreateNew)))','')
    if deltas:
        if capture:raise ValueError('Choose full capture or paired comparison')
        # Reuse the topology and vertex comparator without the resave test harness.
        delta=(HERE.parent/'resave/Delta.cs').read_text('utf8')
        (src/'Delta.cs').write_text(delta[:delta.index('    void SampleDelta(')]+'}\n','utf8')
        patch(surface,'BindCombined(cue,job);var report=new Result();','''BindCombined(cue,job);var report=new Result();
        using var inputMesh=File.OpenRead(File.ReadAllText(path+".reference"));
        prior=inputMesh;
        phase=job.label;
        priorFrame=new byte[checked((int)(prior.Length/doc.duration))];
        if(priorFrame.Length*doc.duration!=prior.Length)throw new InvalidDataException("Frame size mismatch");''')
        patch(watch,'output?.Write(buffer,0,count);','CompareTriangles(buffer,count,tick);')
        patch(surface,'state.geometry=Geometry(t,Emit);','''state.geometry=Geometry(t,Emit);
        File.AppendAllText(path+".delta.jsonl",JsonUtility.ToJson(metric)+"\\n");''')
    rsp=(original/'build.rsp').read_text('utf8').replace(str(original),str(job))
    assert str(job/'player') in rsp and str(original) not in rsp
    assert all(str(job) in line for line in rsp.splitlines() if line.strip().startswith(('-out:','-r:','"')))
    rsp+='\n"'+str(linked)+'"\n"'+str(src/'History.cs')+'"\n'
    if capture:rsp+='"'+str(src/'World.cs')+'"\n'
    if deltas:rsp+='"'+str(src/'Delta.cs')+'"\n'
    (job/'build.rsp').write_text(rsp,'utf8')
    execute([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],job,job/'build.log')
    write(job/'adapter.json',dict(original=original.name,files={f.name:sha(f) for f in [HERE/'LinkedArm.cs',HERE/'bridge.py',HERE/'History.cs',HERE/'player.py']},
        assembly=sha(job/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'),
        world=sha(src/'World.cs') if capture else None,
        guard=sha(HERE.parent/'resave/guard.py') if guarded else None,
        deltas=sha(HERE.parent/'resave/Delta.cs') if deltas else None))
    return job

def run(engine,fixtures,plans=None):
    meta=read(engine/'adapter.json')
    if meta.get('guard'):assert sha(HERE.parent/'resave/guard.py')==meta['guard']
    if meta.get('deltas'):assert sha(HERE.parent/'resave/Delta.cs')==meta['deltas']
    assert meta['assembly']==sha(engine/'player/DirectorStudio_Data/Managed/Assembly-CSharp.dll')
    assert all(sha(HERE/name)==checksum for name,checksum in meta['files'].items())
    if meta.get('world'):assert meta['world']==sha(HERE.parent/'anglecapture/World.cs')
    out=fresh('run')
    start=time.monotonic()
    jobs=[]
    for row in read(fixtures/'report.json'):
        i=str(row['i'])
        assert i.isdigit()
        def add(name,controls=False):
            assert Path(name).name==name
            file=out/(name+'.directorpack')
            shutil.copyfile(fixtures/file.name,file)
            jobs.append(dict(label=name,file=str(file),surfaces=not controls,controls=controls))
        add(i)
        assert row['linked']==sha(out/(i+'.directorpack'))
        if meta.get('deltas'):
            shutil.copyfile(fixtures/(i+'.reference'),out/(i+'.reference'))
        shutil.copyfile((plans or COMBINED/'both-2z1ihbh5')/(i+'.plan.json'),out/(i+'.plan.json'))
        for name in row['invalid']:add(i+'-'+name,True)
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    exe=engine/'player/DirectorStudio.exe'
    execute([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
        '-logFile',out/'player.log'],exe.parent,out/'stdout.log')
    log=(out/'player.log').read_text('utf8',errors='replace')
    assert 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log and not list(out.glob('*.combined.json'))
    rejects=sum(1 for j in jobs if j['controls'])
    assert log.count('REJECTED ')==rejects
    write(out/'run.json',dict(engine=engine.name,fixtures=fixtures.name,seconds=time.monotonic()-start,
        meta=meta,rejected=rejects,nullGfx=True,sidecars=0))
    return out

def verify(out):
    info=read(out/'run.json')
    rows=[]
    for data in read(local(AREA,info['fixtures'])/'report.json'):
        i=str(data['i'])
        assert sha(out/(i+'.directorpack'))==data['linked']
        states=i+'.states.json'
        raw=read(COMBINED/'before-t3g6pvkq'/states)['states']
        target=read(COMBINED/'both-2z1ihbh5'/states)['states']
        actual=read(out/states)['states']
        assert len(actual)==len(raw)==len(target)
        for t,(a,b) in enumerate(zip(actual,target)):
            assert a==b,(i,t,[k for k in b if a.get(k)!=b[k]])
        history=read(out/(i+'.history.json'))['frames']
        assert sha(out/(i+'-copy.directorpack'))==data['linked']
        assert len(history)==40 and read(out/(i+'-again.history.json'))['frames']==history
        for r in history:
            baseline=raw if r['action'] in ('edit','redo') else target
            for k in ('arm','fingers'):assert r[k]==baseline[r['tick']][k],(i,r['action'],r['tick'],k)
        rows.append(dict(i=i,frames=len(actual),history=2*len(history),geometryAndBones=sha(out/states),reverse=True,
            reloaded=True,originalPreserved=True,linked=data['linked']))
    print(rows)
    result=dict(info=info,results=rows)
    if (out/'verified.json').exists():
        assert read(out/'verified.json')==result
    else:
        write(out/'verified.json',result)

if __name__=='__main__':
    if sys.argv[1]=='verify':verify(local(AREA,sys.argv[2]))
    else:
        fixtures=local(AREA,sys.argv[1])
        approved=read(local(AREA,os.environ.get('APPROVED_ARM_RUN','sample-OZt5dh'))/'report.json')
        engine=local(AREA,sys.argv[2]) if len(sys.argv)>2 else build(local(COMBINED,'private-wapinqvd'),approved)
        verify(run(engine,fixtures))
