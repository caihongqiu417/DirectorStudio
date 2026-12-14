"""Test a native release weight on a temporary CPU build, preserving recorded tracks."""
from pathlib import Path
import sys,os,tempfile,shutil
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from casttrial import player as trial
from casttrial.player import BASE,read,write,sha,require,local,play,module
AREA=BASE/'castfade'
SOURCE='b1a7d7e5ae5ef8b614fca66d19cbc3e4b40749ada5650895632058070e29f7e1'
REL=Path('sources/Runtime/StagePlayback.HandGrip.cs')

def replace(text):
    step='ShiftWrist((lift+.0005f)*outward,1);'
    require(text.count(step)==1,'Unexpected surface step')
    return text.replace(step,'ShiftWrist((lift+.0005f)*outward,string.IsNullOrEmpty(q.holdTrack)?Mathf.Clamp01(weight):1);')

def integrate(contact,playback):
    job=Path(os.environ['DIRECTOR_CPU_READBACK']).resolve(strict=True)
    file=job/REL
    require(job.parent==AREA and job.name.startswith('host-') and file.resolve(strict=True)==file and
        file.stat().st_nlink==1 and sha(file)==SOURCE,'Expected matching isolated runtime')
    file.write_text(replace(file.read_text('utf8')),'utf8')
    return trial.integrate(contact,playback)

def check(job):
    trial.check(job)
    before=play.SOURCE/REL
    text=before.read_text('utf8')
    require((job/REL).read_text('utf8')==replace(text),'Wrong release step')
    print(job.name,sha(job/REL),flush=True)

def run(build,host):
    require(shutil.disk_usage(AREA).free>850_000_000,'Low disk space')
    originals=play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE
    with tempfile.TemporaryDirectory(prefix='module-',dir=AREA) as folder:
        file=Path(folder)/'BothTracks.cs'
        file.write_text(module(),'utf8')
        try:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=trial.HERE,AREA,trial.prepare,integrate,file
            job=play.run(build,host,'history-release')
        finally:
            play.HERE,play.AREA,play.prepare,play.integrate,play.MODULE=originals
    check(job)

if __name__=='__main__':
    if sys.argv[1]=='verify':check(local(AREA,sys.argv[2]))
    else:run(local(trial.AREA,sys.argv[1]),local(BASE/'terrain',sys.argv[2]))
