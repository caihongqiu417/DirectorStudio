"""Compare the first ordinary reopen to the prior per-triangle CPU capture."""
from probe import HERE, DEFAULT, DLL, setup, execute, patch, sha, save, read, check
from pathlib import Path
import argparse
import os
import shutil
import tempfile


def run(source, unity):
    area = setup(source.parent.parent)
    check(source.parent == area and read(source/'build.json')['mode']=='guard', source)
    engine=area/'private'
    job=Path(tempfile.mkdtemp(dir=area,prefix='delta-'))
    print(job,flush=True)
    os.environ['DIRECTOR_CPU_READBACK']=str(job)
    (job/'cache').mkdir()
    src=job/'sources'
    shutil.copytree(source/'sources',src)
    for f in src.rglob('*.cs'):
        code=f.read_text('utf8')
        if str(source) in code:
            f.write_text(code.replace(str(source),str(job)),'utf8')
    shutil.copyfile(HERE/'Delta.cs',src/'Delta.cs')
    patch(src/'Combined.cs','InspectGeometry(buffer,count,tick);','CompareTriangles(buffer,count,tick);')
    patch(src/'ReadbackProbe.cs','var test=Resave(job);','var test=ReplayDelta(job);')
    rsp=(source/'build.rsp').read_text('utf8').replace(str(source),str(job))
    check('-out:"'+str(engine/DLL)+'"' in rsp and
          all(str(area) in row for row in rsp.splitlines() if row.strip().startswith(('-out:', '-r:', '"'))),
          'Unexpected compiler target')
    (job/'build.rsp').write_text(rsp+'\n"'+str(src/'Delta.cs')+'"\n','utf8')
    execute([unity/'NetCoreRuntime/dotnet.exe',unity/'DotNetSdkRoslyn/csc.dll','-noconfig','@build.rsp'],
            job,job/'build.log')
    shutil.copyfile(engine/DLL,job/'Assembly-CSharp.dll')
    for original,name in [('0','source'),('0-drift','bad'),('1','other')]:
        shutil.copyfile(source/(original+'.directorpack'),job/(name+'.directorpack'))
    reference=area.parent/'combined/before-t3g6pvkq/0.bin'
    save(job/'input.json',dict(jobs=[dict(controls=True,label=str(source/'0-edited.directorpack'),
                                          file=str(job/'source.directorpack'),prop=str(reference))]))
    exe=engine/'player/DirectorStudio.exe'
    execute([exe,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
             '-logFile',job/'player.log'],exe.parent,job/'stdout.log')
    text=(job/'player.log').read_text('utf8',errors='replace')
    check('READBACK_COMPLETE' in text and 'NullGfxDevice' in text,job)
    save(job/'finished.json',dict(source=source.name,assembly=sha(job/'Assembly-CSharp.dll'),
                                  delta=sha(job/'delta.jsonl'),reference=sha(reference)))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--unity',type=Path,default=Path('D:/ProgramFiles/Unity6.2/Editor/Data'))
    args=parser.parse_args()
    run(args.source.resolve(strict=True),args.unity.resolve(strict=True))
