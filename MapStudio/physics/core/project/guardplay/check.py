"""One temporary CPU player with both the linked reader and structural save guard."""
from pathlib import Path
import sys, shutil, tempfile, os

PROJECT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(PROJECT),str(PROJECT/'ease')]
from safebridge.build import install_guard
import cross
from cross import player, read, write, sha, HOME
from player import execute, UNITY, COMBINED

AREA=HOME/'guardplay'
AREA.mkdir(exist_ok=True)
player.AREA=AREA
os.environ.update(TEMP=str(AREA),TMP=str(AREA),MAP_DIST=str(AREA),DOTNET_CLI_HOME=str(AREA))
DLL='player/DirectorStudio_Data/Managed/Assembly-CSharp.dll'
PROBE=Path(__file__).with_name('GuardProbe.cs')


def upgrade(host):
    work=host/'test'
    src=work/'sources'
    shutil.copytree(host/'sources',src)
    extra=install_guard(src)
    probe=src/PROBE.name
    shutil.copyfile(PROBE,probe)
    main=src/'ReadbackProbe.cs'
    code=main.read_text('utf8')
    marker='var plan = JsonUtility.FromJson<Queue>'
    if code.count(marker)!=1:
        raise ValueError('Unexpected host')
    main.write_text(code.replace(marker,'app.CheckGuardCases(folder);\n        '+marker),'utf8')
    rsp=(host/'build.rsp').read_text('utf8').replace(str(host/'sources'),str(src))
    if '-out:"'+str(host/DLL)+'"' not in rsp:
        raise ValueError('Not a private build')
    (work/'build.rsp').write_text(rsp+'\n"'+str(extra)+'"\n"'+str(probe)+'"\n','utf8')
    execute([UNITY/'NetCoreRuntime/dotnet.exe',UNITY/'DotNetSdkRoslyn/csc.dll',
             '-noconfig','@build.rsp'],work,work/'build.log')
    meta=read(host/'adapter.json')
    meta.update(prior=meta['assembly'],assembly=sha(host/DLL),probe=sha(probe),saveGuard=sha(extra))
    return meta


def verify(job):
    meta=read(job/'run.json')['meta']
    if meta['assembly']==meta['prior'] or meta['probe']!=sha(PROBE) or meta['saveGuard']!=sha(PROJECT/'saveguard/SaveGuard.cs'):
        raise ValueError('Guard build changed')
    cross.verify(job)
    log=(job/'player.log').read_text('utf8',errors='replace')
    for key,protected in [('text',False),('nested',False),('escaped',True),('present',True)]:
        if log.count('GUARD_CASE '+key+' '+str(protected))!=1:
            raise ValueError(key)
    print('4 structural save cases checked')


def run():
    folder,jobs=cross.fixtures()
    with tempfile.TemporaryDirectory(prefix='build-',dir=AREA) as temp:
        player.AREA=Path(temp)
        host=player.build(COMBINED/'private-wapinqvd',jobs,guarded=True,deltas=True)
        meta=upgrade(host)
        (host/'adapter.json').rename(host/'unmodified.json')
        write(host/'adapter.json',meta)
        write(folder/'adapter.json',meta)
        player.AREA=AREA
        job=player.run(host,folder,folder)
        verify(job)


if __name__=='__main__':
    if len(sys.argv)>1:
        verify(player.local(AREA,sys.argv[1]))
    else:
        run()
