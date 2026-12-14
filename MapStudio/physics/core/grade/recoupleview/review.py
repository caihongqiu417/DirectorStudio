"""Paced decode of the complete video and time-indexed visual samples."""
import hashlib
import json
import os
import subprocess
import sys
import time
from html import escape
from pathlib import Path
from urllib.parse import quote
from PIL import Image

folder=Path(sys.argv[1])
film=folder/'compare.mp4'
shot=json.loads((folder/'shot.json').read_bytes())
sequence=shot['ticks']
assert sequence==list(range(124))
points=[0,24,42,60,65,68,69,70,71,72,73,74,76,78,80,82,84,86,98,123]
labels=['front','detail','reverse']
digest=[]
window=Image.new('RGB',(3*435,7*225),'#0c1824')
command=['ffmpeg','-hide_banner','-loglevel','error','-threads','1','-re','-i',str(film),'-filter_threads','1',
         '-map','0:v:0','-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','pipe:1']
begin=time.perf_counter()
with subprocess.Popen(command,stdout=subprocess.PIPE) as play:
    for index in range(372):
        data=play.stdout.read(1740*900*3)
        assert len(data)==1740*900*3
        digest.append(hashlib.sha256(data).hexdigest())
        angle,tick=divmod(index,124)
        if tick in points:
            page=Image.frombytes('RGB',(1740,900),data)
            i=points.index(tick)
            window.paste(page.resize((435,225),Image.Resampling.BILINEAR),(435*(i%3),225*(i//3)))
            if (angle,tick) in [(0,82),(1,72),(2,80)]:
                page.save(folder/f'{labels[angle]}-{tick}.jpg',quality=95)
        if tick==123:
            window.save(folder/f'{labels[angle]}-review.jpg',quality=92)
        time.sleep(max(0,begin+(index+1)/24-time.perf_counter()))
    assert play.stdout.read(1)==b'' and play.wait()==0
elapsed=time.perf_counter()-begin
assert len(set(digest))==372
stats={'sha256':hashlib.sha256(film.read_bytes()).hexdigest(),'decodeWallSeconds':elapsed,
       'samples':points,'frames':len(digest),'unique':len(set(digest)),
       'maxJointMM':max(layer['maxJointMM'] for layer in shot['parts'])}
print(stats)
(folder/'playback.json').write_text(json.dumps({**stats,'rgb24SHA256':digest}),encoding='utf8')

html=Path(__file__).with_name('viewer.html').read_text('utf8')
for i,layer in enumerate(shot['parts']):
    path=Path(layer['path'])
    assert path.exists()
    rel=Path(os.path.relpath(path,folder)).as_posix()
    html=html.replace('TAKE_'+str(i),escape(quote(rel)))
(folder/'review.html').write_text(html,encoding='utf8')
