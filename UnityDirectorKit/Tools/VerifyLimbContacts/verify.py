"""Build the installed runtime in two separate Win64 hosts and replay the same saved work."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
import subprocess
import sys
from PIL import Image,ImageChops,ImageStat

here=Path(__file__).resolve().parent
root=here.parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--unity',type=Path,required=True)
p.add_argument('--workspace',type=Path,required=True)
p.add_argument('--skip-build',action='store_true')
p.add_argument('--one',choices=['author','reopen'])
a=p.parse_args();base=a.workspace.resolve();ev=base/'evidence';ev.mkdir(exist_ok=True,parents=True)

def build(label):
    host=base/('host-'+label.lower());assets=host/'Assets';assets.mkdir(exist_ok=True,parents=True)
    for name in ('LimbProbe','RigSurvey'):shutil.copy2(here/(name+'.cs.txt'),assets/(name+'.cs'))
    exe=base/label/'Director.exe'
    subprocess.run([sys.executable,root/'Tools/build_client.py','--unity',a.unity,'--host',host,'--out',exe],check=True)
    return exe
if not a.skip_build:
    with ThreadPoolExecutor(2) as pool:list(pool.map(build,('A','B')))
for label,mode in [('A','author'),('B','reopen')]:
    if a.one and mode!=a.one:continue
    subprocess.run([base/label/'Director.exe','-batchmode','-force-d3d11','-limb-pass',mode,'-evidence',ev,
        '-director-workspace',base/('workspace-'+label),'-logFile',base/(mode+'.log')],check=True,timeout=240)
if a.one:sys.exit(0)
author=json.loads((ev/'author.json').read_text('utf8'))
reopened=json.loads((ev/'reopen.json').read_text('utf8'))
assert reopened['samples']==author['samples']
assert len(author['frames'])==146
assert reopened['frames']==author['frames'], 'Full seconds diverge across clean hosts'
for f in author['frames']:
    assert f['triangleError']<0.0015
    if f['status']=='Reached':assert f['gap']<=.01
result={'unity':author['unity'],'gpu':author['gpu'],'observations':len(author['samples']),'identicalSavedSamplesInSeparateHost':True,'trackedActorFrames':len(author['frames']),'worstTargetTriangleErrorMeters':max(f['triangleError'] for f in author['frames']),'peakReachedGapMeters':max(f['gap'] for f in author['frames'] if f['status']=='Reached'),'shots':[]}
for index,name in enumerate(('front','reverse')):
    folder=ev/name;count=len(list(folder.glob('*.jpg')));assert count==73
    image=Image.open(folder/'0024.jpg').convert('RGB');other=Image.open(ev/f'reopen-{index}.jpg').convert('RGB')
    delta=ImageStat.Stat(ImageChops.difference(image,other)).mean;assert max(delta)<1,delta
    movie=ev/('正面接触.mp4' if index==0 else '反面接触.mp4')
    subprocess.run(['ffmpeg','-y','-loglevel','error','-framerate','24','-i',folder/'%04d.jpg','-frames:v',str(count),
        '-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',movie],check=True)
    played=ev/(name+'-playback.json');subprocess.run([sys.executable,root/'Tools/MotionReview/playback.py',movie,played],check=True)
    result['shots'].append({'movie':movie.name,'frames':count,'fps':24,'size':list(image.size),'reopenedFrame24MeanRgb8Delta':delta,'playback':json.loads(played.read_text())})
(ev/'comparison.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
