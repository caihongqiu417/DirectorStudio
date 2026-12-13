from sample import local,load,create,write,HERE,sys,Path,os,command
import json,subprocess

def latest(base):
    return max((p for p in base.glob('10.*') if '-' not in p.name),key=lambda p:tuple(map(int,p.name.split('.'))))

def build(out):
    dotnet=Path(os.environ['ProgramFiles'])/'dotnet'
    runtime=latest(dotnet/'shared/Microsoft.NETCore.App')
    sdk=latest(dotnet/'sdk')
    refs=[f'-r:"{p}"' for p in sorted(runtime.glob('*.dll')) if p.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in p.name]
    (out/'refs.rsp').write_text('\n'.join(refs),'utf8')
    for name in ['Distance','Program']:
        command([dotnet/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig','-nostdlib+','-optimize+',
            '-parallel-','-main:'+name,'-out:'+name+'.dll','@refs.rsp',HERE/'Distance.cs',HERE.parent/'sweep/Linear.cs'],out,out/(name+'.log'))
        write(out/(name+'.runtimeconfig.json'),dict(runtimeOptions=dict(tfm='net10.0',
            framework=dict(name='Microsoft.NETCore.App',version=runtime.name))))

def solve(stage):
    out=create('surface')
    build(out)
    for name in load(stage/'run.json')['inputs']:
        assert name.isdigit()
        stem=stage/name
        for app,ext,args in [('Distance','.json',[stem]),('Program','.sweep.json',[stem.with_suffix('.bin'),str(len(load(stem.with_suffix('.states.json'))['states']))])]:
            raw=subprocess.check_output(['dotnet',out/(app+'.dll'),*args],cwd=out)
            values=list(map(json.loads,raw.splitlines()))
            write(out/(name+ext),values)
            if app=='Program':print(name,'flagged',[(r['tick'],len(r['rows'])) for r in values if r['rows']],flush=True)
            else:print(name,'count',len(values),flush=True)
    write(out/'run.json',dict(stage=stage.name))
    return out

if __name__=='__main__':solve(local(sys.argv[1]))
