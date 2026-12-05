"""Open a sample work through the real Windows client, audition an installed actor, then undo and reopen."""
import json
import os
import re
import runpy
import shutil
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageChops

root=Path(__file__).resolve().parents[3]
t=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
v=t['v']
out=root/'Evidence/CastComparison';out.mkdir(exist_ok=True,parents=True)
doc=dict(version=1,title='试镜底本',duration=48,fps=24,importedCast=[],
    actors=[dict(id='lead',asset='Shino',name='守灯人',position=v(.2,0,.1),yaw=0,
        path=[dict(frame=0,position=v(.2,0,.1)),dict(frame=39,position=v(.4,0,.15))])],
    dialogue=[dict(id='line',actor='lead',text='保持原来这句对白。',start=5,length=39)],
    stage=dict(set='Studio',intensity=.6,hour=14),
    shots=[dict(id='medium',name='作品中景',start=0,keys=[dict(frame=0,position=v(.8,1.5,3.3),aim=v(.2,1.17,0),focal=55,aperture=12,focus=3)])],
    lamps=[dict(id='key',name='主光',position=v(-1.1,2.5,1.6),intensity=2.6,radius=.4,range=6,enabled=True,color=dict(r=1,g=.94,b=.85,a=1)),
           dict(id='fill',name='轮廓',position=v(1.1,1.8,2),intensity=1.3,radius=.3,range=6,enabled=True,color=dict(r=.83,g=.93,b=1,a=1))])
project=out/'测试.director';t['write'](project,doc)
work=Path(tempfile.mkdtemp(prefix='DirectorAudition-'))
exe=t['private_player'](root/'Build/Windows/DirectorStudio.exe',work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('CastComparisonProbe.cs'))
shutil.copytree(root/'Assets/StreamingAssets/Casting/Einar',exe.parent/'DirectorStudio_Data/StreamingAssets/Casting/Einar',dirs_exist_ok=True)
shutil.copyfile(root/'Assets/StreamingAssets/Examples/HarborLetter.director',exe.parent/'DirectorStudio_Data/StreamingAssets/Examples/HarborLetter.director')
log=out/'Player.log'
# A real window includes the IMGUI cast picker; offline movie mode only renders the film camera.
subprocess.run([str(exe),'-force-d3d11','-screen-fullscreen','0','-screen-width','1280','-screen-height','760','-logFile',str(log),str(project)],
               cwd=exe.parent,check=True,timeout=150,env={**os.environ,'CAST_COMPARE_DIR':str(out)})
assert (out/'verified.txt').exists()
images=[Image.open(out/(s+'.png')).convert('RGB') for s in ('A','B')]
assert images[0].size==images[1].size==(800,800)
assert any(x>58 for _,x in ImageChops.difference(*images).getextrema())
entries=log.read_text('utf8',errors='replace').splitlines()
samples=[re.search(r'CAST_CROWN (\S+) asset=(\S+) topY=([0-9.]+) topX=([0-9.]+) eyesPx=([0-9.]+)',line) for line in entries if 'CAST_CROWN ' in line]
assert len(samples)==4 and {m[1] for m in samples}=={'front','three-quarter'}
for m in samples:
    assert .5<float(m[3])<=.97 and .02<float(m[4])<.98 and float(m[5])>=45
print('\n'.join(line for line in entries if 'CAST_COMPARE_OK' in line or 'CAST_CROWN' in line))
