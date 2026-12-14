from pathlib import Path
import sys,json,os,shutil,tempfile,math
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'player'))
from run import CORE
from run import command,UNITY,compile_player,sha,write
BASE=CORE/'project'
ROOT=BASE/'wrist'
os.environ.update(TEMP=str(ROOT),TMP=str(ROOT),MAP_DIST=str(ROOT),DOTNET_CLI_HOME=str(ROOT),
 DOTNET_CLI_TELEMETRY_OPTOUT='1',DOTNET_PROCESSOR_COUNT='1',CUDA_VISIBLE_DEVICES='-1',PYTHONDONTWRITEBYTECODE='1')
def load(path):return json.loads(path.read_text('utf-8-sig'))
def create(tag):
    out=Path(tempfile.mkdtemp(prefix=tag+'-',dir=ROOT));print(out,flush=True)
    return out
def patch(file,changes):
    code=file.read_text('utf8')
    for old,new in changes:
        assert code.count(old)==1,old
        code=code.replace(old,new)
    file.write_text(code,'utf8')
def engine():
    out=create('engine')
    compile_player(out)
    src=out/'sources'
    shutil.copyfile(HERE/'Probe.cs',src/'Swivel.cs')
    shutil.copyfile(HERE.parent/'early/Probe.cs',src/'Mesh.cs')
    patch(src/'ReadbackProbe.cs',[
        ('if(job.skeleton){','if(job.surfaces){SetupSwivel(job);Early(job);continue;}\nif(job.skeleton){'),
        ('app.Seek(frame);','app.Seek(frame);Swivel(cue,frame);')])
    patch(src/'Mesh.cs',[('public Row row;','public Row row;public StageSample prepared,placed,fitted;'),
        ('var state=new State{row=row,tag=test.tag,','var state=new State{row=row,tag=test.tag,prepared=app.Stage.prepared,placed=app.Stage.placed,fitted=app.Stage.fitted,')])
    patch(src/'Runtime/StagePlayback.Contact.cs',[
        ('int t=frame-cue.frame;','prepared=WristStage(cue);int t=frame-cue.frame;'),
        ('bool passed=t>=0 && exchange.valid;', 'placed=WristStage(cue);bool passed=t>=0 && exchange.valid;'),
        ('FitTransferFingers(cue,frame,blend,exchange.valid,authored,prop);','FitTransferFingers(cue,frame,blend,exchange.valid,authored,prop);fitted=WristStage(cue);')])
    with (out/'build.rsp').open('a',encoding='utf8') as f:
        for name in ['Swivel.cs','Mesh.cs']:f.write('\n"'+str(src/name)+'"\n')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],out,out/'recompile.log')
    return out

def run(private,plans):
    out=create('read')
    tasks=[]
    for i,plan in enumerate(plans):
        label=str(i)
        source=BASE/'review10'/(label+'-avoid.directorpack')
        assert sha(source)==plan['copy']
        target=out/(label+'.directorpack')
        shutil.copyfile(source,target)
        tasks.append(dict(label=label,file=str(target),surfaces=True))
        write(out/(label+'.elbow.json'),plan)
        write(out/(label+'.plan.json'),dict(trials=[dict(actor=plan['actor'],side=plan['side'],tag='arm',ticks=plan['ticks'])]))
    write(out/'input.json',dict(jobs=tasks))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    exe=private/'player/DirectorStudio.exe'
    command([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
        '-logFile',out/'player.log'],exe.parent,out/'stdout.log',720)
    text=(out/'player.log').read_text('utf8',errors='replace')
    assert 'READBACK_COMPLETE' in text and 'NullGfxDevice' in text
    write(out/'run.json',dict(engine=private.name,nullGfx=True,rewindChecked=True))
    return out
if __name__=='__main__':engine()
