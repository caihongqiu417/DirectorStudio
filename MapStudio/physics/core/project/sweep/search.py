"""Probe one extra, bounded receiver pose per measured motion interval in a private Player."""
from pathlib import Path
import os,sys,hashlib,json,zipfile,tempfile,subprocess,shutil

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'player'))
from run import compile_player,sha,command,write,UNITY,CORE
from summary import delta

BASE=CORE/'project'
SWEEP=BASE/'sweep'
os.environ.update(TEMP=str(SWEEP),TMP=str(SWEEP),MAP_DIST=str(SWEEP),CUDA_VISIBLE_DEVICES='-1',
    DOTNET_CLI_HOME=str(SWEEP),DOTNET_PROCESSOR_COUNT='1',DOTNET_CLI_TELEMETRY_OPTOUT='1',
    OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',OMP_NUM_THREADS='1',PYTHONDONTWRITEBYTECODE='1')

def folder(name):
    out=Path(tempfile.mkdtemp(prefix=name+'-',dir=SWEEP))
    print(out,flush=True)
    return out

def local(name):
    path=(SWEEP/name).resolve(strict=True)
    if path.parent!=SWEEP:raise ValueError('Expected a sweep run')
    return path

def load(file):
    return json.loads(file.read_text('utf-8-sig'))

def doc(source):
    with zipfile.ZipFile(source) as z:return json.loads(z.read('project.director'))

def engine():
    out=folder('engine')
    compile_player(out)
    router=out/'sources/ReadbackProbe.cs'
    old=router.read_text('utf8')
    assert old.count('if(job.skeleton){')==1
    router.write_text(old.replace('if(job.skeleton){','if(job.label.StartsWith("early")){Early(job);continue;}\nif(job.skeleton){'),'utf8')
    path=out/'sources/Probe.cs'
    original=(HERE.parent/'early/Probe.cs').read_text('utf8')
    guard='test.key.start+test.key.Length-1>cue.frame'
    assert original.count(guard)==1
    path.write_text(original.replace(guard,'test.actor!=cue.receiver || test.side!=cue.receiverHand || '+
        '(test.key.start<=cue.frame ? test.key.start+test.key.Length-1>cue.frame : test.key.start+test.key.Length>cue.carryEnd)'),'utf8')
    with (out/'build.rsp').open('a',encoding='utf8') as rsp:rsp.write('\n"'+str(path)+'"\n')
    command([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],out,out/'recompile.log')
    command([sys.executable,'-B',HERE/'build.py'],out,out/'linear.log')
    write(out/'probe.json',dict(probe=sha(path),router=sha(router),linear=sha(HERE/'Linear.cs')))
    return out

def sample(out,private,jobs):
    tasks=[]
    inputs={}
    for label,(src,trials) in jobs.items():
        inputs[label]=sha(src)
        target=out/(label+'.directorpack')
        shutil.copyfile(src,target)
        tasks.append(dict(label=label,file=str(target),surfaces=True))
        write(out/(label+'.plan.json'),dict(trials=trials))
    write(out/'input.json',dict(jobs=tasks))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    driver=private/'player/DirectorStudio.exe'
    command([driver,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
             '-logFile',out/'player.log'],driver.parent,out/'stdout.log',720)
    log=(out/'player.log').read_text('utf8',errors='replace')
    assert 'NullGfxDevice' in log and 'READBACK_COMPLETE' in log
    for label,(src,trials) in jobs.items():
        assert inputs[label]==sha(src)==sha(out/(label+'.directorpack'))
    write(out/'run.json',dict(inputs=inputs,engine=private.name,nullGfx=True,rewindChecked=True))

def make(document,tick,v,bone='Hand'):
    cue,=document['handoffs']
    assert cue['missOnPurpose']
    actor=cue['receiver']
    side=cue['receiverHand']
    trial=dict(actor=actor,side=side,ticks=[tick,tick+1],tag='control')
    if v is None:return trial
    pre=tick<cue['frame']
    start=cue['carryStart'] if pre else cue['frame']+1
    end=cue['frame'] if pre else cue['carryEnd']-1
    ramp=max(2,round(document['fps']*.2))
    entry=min(tick-start,ramp)
    exit=min(end-tick-1,ramp)
    if entry<1 or exit<1:raise ValueError('No smooth window')
    key=dict(name='帧间避让',start=tick-entry,fadeIn=entry,hold=2,fadeOut=exit,weight=1,
        joints=[dict(joint=side+bone,degrees=dict(zip('xyz',v)),delayFrames=0,curve=[])])
    key['id']=hashlib.sha256((actor+cue['id']+json.dumps(key,sort_keys=True)).encode()).hexdigest()[:32]
    return dict(trial,key=key,tag=bone+','.join(map(str,v)))

def inspect(out,private,name):
    plan=load(out/(name+'.plan.json'))['trials']
    states=load(out/(name+'.states.json'))['states']
    assert len(states)==2*len(plan)
    raw=subprocess.check_output(['dotnet',private/'Linear.dll',out/(name+'.bin'),str(len(states)),'batch'],cwd=out)
    stats=[json.loads(r) for r in raw.splitlines()]
    results=[]
    for j,(trial,stat) in enumerate(zip(plan,stats,strict=True)):
        k=2*j
        who=trial['actor']+'.'+trial['side']
        assert stat['tick']==trial['ticks'][0]
        a,b=[r['row'] for r in states[k:k+2]]
        if 'key' not in trial:base=[a,b]
        drift=[delta(p,q) for p,q in zip(base,(a,b))]
        assert all(r['prop']==dict(deg=0,mm=0) for r in drift)
        step=delta(a,b)[who]
        result=dict(trial=trial,step=step,flags=stat['flags'],
            drift={key:max(r[who][key] for r in drift) for key in step})
        results.append(result)
        if not stat['flags'] or 'key' not in trial:
            print(stat['tick'],trial['tag'],stat['flags'],round(step['wristDeg'],2),round(step['relativeDeg'],2),
                  round(result['drift']['palmMm'],2),flush=True)
    write(out/(name+'.results.json'),results)

def search(verified,private,amplitudes):
    out=folder('trial')
    jobs={}
    for path in verified.glob('[0-9].json'):
        baseline=load(path)
        if not baseline['events']:continue
        file=BASE/'review08'/(path.stem+'-avoid.directorpack')
        assert sha(file)==baseline['copy']
        document=doc(file)
        ticks=sorted(set(event['tick'] for event in baseline['events']))
        options=[None]+[[d*sign if k==axis else 0 for k in range(3)] for d in amplitudes for axis in range(3) for sign in (-1,1)]
        if amplitudes:
            plan=[make(document,t,v) for t in ticks for v in options]
        else:
            plan=[]
            for t in ticks:
                if sys.argv[-1]=='refine':
                    if t<document['handoffs'][0]['frame']:
                        plan.append(make(document,t,None))
                        plan.extend(make(document,t,[x,y,z]) for x in [-5,-3,-1] for y in [8,10,12] for z in [-8,-12,-16])
                    continue
                plan.append(make(document,t,None))
                if t<document['handoffs'][0]['frame']:
                    plan.extend(make(document,t,[v if k==axis else 0 for k in range(3)],bone)
                                for bone in ['Forearm','UpperArm'] for axis in range(3) for v in [-4,4,-8,8])
                    plan.extend(make(document,t,[x,y,z]) for x in [-2,0,2] for y in [4,7] for z in [-5,5])
                else:
                    plan.extend(make(document,t,[x,y,z]) for x in [-2,-3,-4] for y in [-1,-3] for z in [0,-2])
        jobs['early'+path.stem]=(file,plan)
    assert jobs
    sample(out,private,jobs)
    for name in jobs:inspect(out,private,name)

if __name__=='__main__':
    search(local(sys.argv[1]),engine() if len(sys.argv)<3 else local(sys.argv[2]),
           [] if sys.argv[-1] in ('arms','refine') else [float(v) for v in sys.argv[3:]] or [5,10,16])
