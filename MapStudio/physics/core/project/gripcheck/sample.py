"""Isolated native Player. No production assemblies or user documents are altered."""
from pathlib import Path
import os,sys,json,tempfile,shutil,zipfile,hashlib
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'player'))
from run import CORE,compile_player,command,UNITY,write,sha
BASE=CORE/'project'
AREA=BASE/'gripcheck'
AREA.mkdir(exist_ok=True)
os.environ.update(TEMP=str(AREA),TMP=str(AREA),MAP_DIST=str(AREA),DOTNET_CLI_HOME=str(AREA),DOTNET_PROCESSOR_COUNT='1',
  DOTNET_CLI_TELEMETRY_OPTOUT='1',CUDA_VISIBLE_DEVICES='-1',PYTHONDONTWRITEBYTECODE='1',OPENBLAS_NUM_THREADS='1',
  OMP_NUM_THREADS='1',MKL_NUM_THREADS='1')

def create(prefix):
    path=Path(tempfile.mkdtemp(prefix=prefix+'-',dir=AREA))
    print(path,flush=True)
    return path

def local(name):
    path=(AREA/name).resolve(strict=True)
    if path.parent!=AREA:raise ValueError('Expected an independent gripcheck trial')
    return path

def load(path):return json.loads(path.read_text('utf-8-sig'))
def document(path):
    with zipfile.ZipFile(path) as f:return json.loads(f.read('project.director'))

def setup(soft=False):
    out=create('engine')
    compile_player(out)
    src=out/'sources'
    router=src/'ReadbackProbe.cs'
    code=router.read_text('utf8')
    assert code.count('if(job.skeleton){')==1
    code=code.replace('if(job.skeleton){','if(job.controls){TailPose(job);continue;}\nif(job.surfaces){Early(job);continue;}\nif(job.skeleton){')
    if soft:
        assert code.count('app.Seek(frame);')==1
        code=code.replace('app.Seek(frame);','app.Seek(frame);\n        ApplyRelease(frame);')
    router.write_text(code,'utf8')
    test=(HERE.parent/'early/Probe.cs').read_text('utf8')
    for old,new in [
      ('public Row row;','public Row row; public List<Pad> pads=new List<Pad>(); public DigitFrame fingers;'),
      ('report.states.Add(state);','state.fingers=app.Stage.FingerMap(cue.giver,cue.giverHand).SampleLocals();report.states.Add(state);'),
      ('var capture=report.states[offset+i];','var capture=report.states[offset+i];if(JsonUtility.ToJson(capture.fingers)!=JsonUtility.ToJson(app.Stage.FingerMap(cue.giver,cue.giverHand).SampleLocals()))throw new InvalidDataException("Rewind changed fingers");'),
      ('int offset=report.states.Count;', '''int offset=report.states.Count;
       if (offset==0)using(var digits=new BinaryWriter(File.Open(path+".digits.bin",FileMode.CreateNew)))
          foreach(var (id,side) in monitored)
             DigitGroups(digits,app.Stage.FingerMap(id,side),skins[id+side]);'''),
      ('state.elbows.Add(arm.elbow.position);','state.pads.Add(app.Stage.ReadPad(id,side));state.elbows.Add(arm.elbow.position);'),
      ('if(!arm.elbow.position.Equals(capture.elbows[j])','if(JsonUtility.ToJson(app.Stage.ReadPad(id,side))!=JsonUtility.ToJson(capture.pads[j])||!arm.elbow.position.Equals(capture.elbows[j])')]:
        assert test.count(old)==1
        test=test.replace(old,new)
    if soft:
        assert test.count('var report=new Result();')==1
        test=test.replace('var report=new Result();','PrepareRelease(cue,job);var report=new Result();')
        shutil.copyfile(HERE/'Release.cs',src/'Release.cs')
    (src/'HandSurface.cs').write_text(test,'utf8')
    shutil.copyfile(HERE/'Probe.cs',src/'Pads.cs')
    with (out/'build.rsp').open('a',encoding='utf8') as f:
        for file in ['HandSurface.cs','Pads.cs']:f.write('\n"'+str(src/file)+'"\n')
        if soft:f.write('\n"'+str(src/'Release.cs')+'"\n')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],out,out/'pads.log')
    write(out/'version.json',dict(soft=soft,source=sha(src/'HandSurface.cs'),router=sha(router),pads=sha(src/'Pads.cs'),
        release=sha(src/'Release.cs') if soft else None))
    return out

def sample(engine,sources,track=None):
    out=create('read')
    jobs=[]
    inputs={}
    for index,source in enumerate(sources):
        name=str(index)
        inputs[name]=sha(source)
        target=out/(name+'.directorpack')
        shutil.copyfile(source,target)
        if track:
            data=load(track/(name+'.sdk.json'))
            assert data['copy']==inputs[name]
            write(out/(name+'.sdk.json'),data)
        d=document(source)
        h,=d['handoffs']
        assert [a['id'] for a in d['actors']]==[h['giver'],h['receiver']]
        task=dict(actor=h['giver'],side=h['giverHand'],ticks=list(range(d['duration'])),tag='full')
        jobs.append(dict(label=name,file=str(target),surfaces=True))
        write(out/(name+'.plan.json'),dict(trials=[task]))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    player=engine/'player/DirectorStudio.exe'
    command([player,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
      '-logFile',out/'player.log'],player.parent,out/'stdout.log',720)
    text=(out/'player.log').read_text('utf8',errors='replace')
    assert 'READBACK_COMPLETE' in text and 'NullGfxDevice' in text
    for i,p in enumerate(sources):
        assert inputs[str(i)]==sha(p)==sha(out/(str(i)+'.directorpack'))
    write(out/'run.json',dict(inputs=inputs,rewindChecked=True,nullGfx=True,engine=engine.name,track=track.name if track else None))
    return out

if __name__=='__main__':
    engine=local(sys.argv[1]) if len(sys.argv)>1 else setup()
    if len(sys.argv)>2:
        folder=local(sys.argv[2])
        sources=sorted(folder.glob('*.directorpack'))
    else:
        report=load(BASE/'review09/result.json')
        sources=[BASE/'review09'/(str(rec['i'])+'-avoid.directorpack') for rec in report['clips']]
        assert all(sha(src)==rec['copy'] for src,rec in zip(sources,report['clips']))
    assert sources
    sample(engine,sources)
