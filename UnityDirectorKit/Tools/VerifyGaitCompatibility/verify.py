"""Install one SDK tarball in a fresh host; record legacy poses from its Windows Player."""
import argparse
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess

ROOT=Path(__file__).resolve().parents[2]
FIXTURE=ROOT/'Tools/VerifyUPM'
spec=importlib.util.spec_from_file_location('director_upm_verification',FIXTURE/'verify.py')
upm=importlib.util.module_from_spec(spec)
spec.loader.exec_module(upm)


def record(archive,unity,out):
    out.mkdir(parents=True,exist_ok=True)
    host=out/'Project'
    if (host/'Library').exists():raise ValueError('Choose a new host directory')
    for name in ['Assets/Editor','Packages','Input','ProjectSettings']:(host/name).mkdir(parents=True,exist_ok=True)
    copied=host/'Input'/archive.name
    shutil.copy2(archive,copied)
    upm.save(host/'Packages/manifest.json',{'dependencies':{'com.cinematic.director':'file:../Input/'+copied.name}})
    (host/'ProjectSettings/ProjectVersion.txt').write_text('m_EditorVersion: 6000.2.6f2\n',encoding='utf8')
    shutil.copy2(FIXTURE/'HostBuild.cs',host/'Assets/Editor/HostBuild.cs')
    shutil.copy2(Path(__file__).with_name('HostProbe.cs'),host/'Assets/HostProbe.cs')
    works=out/'works';works.mkdir(exist_ok=True)
    for work in ['MeasuredWalk','TideCoast','TwoRigContact']:
        file=ROOT/'Examples'/(work+'.director.json')
        shutil.copy2(file,works/file.name)
    env=os.environ.copy();env.update(DIRECTOR_UPM_TRIAL=str(out),DIRECTOR_UPM_HOST='empty')
    env.setdefault('ALLUSERSPROFILE',env.get('PROGRAMDATA',r'C:\ProgramData'))
    subprocess.run([str(unity),'-batchmode','-nographics','-quit','-projectPath',str(host),'-buildTarget','Win64',
                    '-executeMethod','HostBuild.Run','-logFile',str(out/'Editor.log')],env=env,check=True,timeout=1800)
    upm.private_player(out/'Player/Host.exe',out,env)
    if not (out/'complete.txt').is_file():raise RuntimeError('Player did not finish the pose sweep')
    upm.save(out/'input.json',{'archive':copied.name,'sha256':upm.digest(copied),'works':{p.name:upm.digest(p) for p in works.glob('*.json')}})


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    for name in ['archive','unity','output']:args.add_argument('--'+name,required=True,type=Path)
    a=args.parse_args();record(a.archive.resolve(),a.unity.resolve(),a.output.resolve())
