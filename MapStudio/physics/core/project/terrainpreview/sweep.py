"""Linear vertex sweeps between sampled poses. No change to the approved clips."""
from pathlib import Path
import json, os, struct, subprocess, sys, tempfile
from assess import read, require, trial, sha, Shot

HERE=Path(__file__).resolve().parent
DOTNET=Path(os.environ['ProgramFiles'])/'dotnet'


def build(out):
    os.environ.update(DOTNET_CLI_HOME=str(out),DOTNET_CLI_TELEMETRY_OPTOUT='1',
                      DOTNET_PROCESSOR_COUNT='1',TEMP=str(out),TMP=str(out))
    def latest(folder):
        return max((p for p in folder.glob('10.*') if '-' not in p.name),
                   key=lambda p:tuple(map(int,p.name.split('.'))))
    sdk=latest(DOTNET/'sdk')
    runtime=latest(DOTNET/'shared/Microsoft.NETCore.App')
    refs=[f'-r:"{f}"' for f in sorted(runtime.glob('*.dll'))
          if f.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in f.name]
    (out/'refs.rsp').write_text('\n'.join(refs),'utf8')
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-noconfig','-nologo','-nostdlib+',
        '-parallel-','-optimize+','-main:SweepBox','-out:box.dll','@refs.rsp',HERE.parent/'sweep/Linear.cs',
        HERE/'SweepBox.cs'],cwd=out,check=True)
    (out/'box.runtimeconfig.json').write_text(json.dumps(dict(runtimeOptions=dict(tfm='net10.0',
        framework=dict(name='Microsoft.NETCore.App',version=runtime.name)))),'utf8')


def scan(out,source,motion):
    body,af,box,bf=motion
    require(len(body)==len(box),'Frame count')
    with subprocess.Popen([DOTNET/'dotnet.exe',out/'box.dll',str(len(body))],cwd=out,
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        rows=[]
        for tick,(actors,objects) in enumerate(zip(body,box,strict=True)):
            def mesh(v,f):
                return struct.pack('<iii',1,0,len(f))+v[f].astype('<f4').tobytes()
            data=mesh(actors,af)+mesh(objects,bf)
            proc.stdin.write(struct.pack('<i',len(data))+data)
            proc.stdin.flush()
            if tick:
                r=json.loads(proc.stdout.readline())
                require(r['tick']==tick-1,'Frame order')
                rows.append(r)
        proc.stdin.close()
        require(proc.wait()==0 and len(rows)==len(body)-1,'Partial scan')
    (out/(source+'.json')).write_text(json.dumps(rows,allow_nan=False),'utf8')
    flags=[(r['tick'],x) for r in rows for x in r['rows']]
    result=dict(source=source,intervals=len(rows),checks=sum(r['checks'] for r in rows),
                crossings=sorted({tick for tick,x in flags if x['between']==1}),
                unresolved=sum(min(x['start'],x['end'],x['between'])<0 for _,x in flags))
    print(result,flush=True)
    return result


if __name__=='__main__':
    player=Path(sys.argv[1])
    out=Path(tempfile.mkdtemp(prefix='sweep-',dir=player.parent.parent/'terrainpreview'))
    print(out,flush=True)
    build(out)
    reports=[]
    for label in ['4-before','4-after']:
        s=Shot(player,label)
        s.verify()
        actor=s.models[s.plan['actor']]
        box=s.models[sys.argv[2]]
        reports.append(scan(out,label,(actor.actual,actor.faces,box.actual,box.faces)))
    for value in sys.argv[3:]:
        folder=Path(value)
        require(sha(folder/'poses.json')==read(folder/'checks.json')['input'],'Preview changed')
        for p in read(folder/'poses.json')[1:]:
            require(p['crate']==sys.argv[2],'Different box')
            name=folder.name+'-'+str(p['i'])
            result=scan(out,name,trial(folder,p,None,motion=True))
            result.update(input=sha(folder/'poses.json'),output=sha(out/(name+'.json')))
            reports.append(result)
    (out/'results.json').write_text(json.dumps(reports,indent=2),'utf8')
