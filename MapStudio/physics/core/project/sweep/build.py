"""Compile without dependency restore. The working directory holds all transient files."""
import json, os, pathlib, subprocess
Path=pathlib.Path
root=Path.home()/'Documents/ZaojingReview/CinePhysics-1213/core/project/sweep'
out=Path.cwd().resolve()
assert out.parent==root.resolve()
os.environ.update(DOTNET_PROCESSOR_COUNT="1",DOTNET_CLI_HOME=str(out),DOTNET_CLI_TELEMETRY_OPTOUT="1",
                  TEMP=str(out),TMP=str(out),MAP_DIST=str(out),CUDA_VISIBLE_DEVICES="-1")
dotnet=Path(os.environ['ProgramFiles'])/'dotnet'
def latest(base):
    return max((f for f in base.glob('10.*') if '-' not in f.name),key=lambda f:tuple(map(int,f.name.split('.'))))
runtime=latest(dotnet/'shared/Microsoft.NETCore.App')
sdk=latest(dotnet/'sdk')
refs=[f'-r:"{f}"' for f in sorted(runtime.glob('*.dll')) if f.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in f.name]
with open('refs.rsp','x',encoding='utf8') as f:f.write('\n'.join(refs))
subprocess.run([dotnet/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig','-nostdlib+','-optimize+',
                '-parallel-','-out:Linear.dll','@refs.rsp',Path(__file__).with_name('Linear.cs')],check=True)
with open('Linear.runtimeconfig.json','x') as f:
    json.dump(dict(runtimeOptions=dict(tfm='net10.0',framework=dict(name='Microsoft.NETCore.App',version=runtime.name))),f)
subprocess.run([dotnet/'dotnet.exe','Linear.dll'],check=True)
