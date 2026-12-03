"""真实独立 Player 比较相同布置在不同物理尺寸下的灯光与构图，分别测量光栅和光追。"""
from pathlib import Path
import copy,json,os,subprocess
import numpy as np
from PIL import Image
root=Path(__file__).resolve().parents[1];out=root/'Evidence'/'StudioScale';out.mkdir(parents=True,exist_ok=True)
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
def v(x,y,z):return dict(x=x,y=y,z=z)
def rgb(r,g,b):return dict(r=r,g=g,b=b,a=1)
def build(size):
    c=v(0,.45*size,0);sub=dict(id='check',asset='Crate',name='同一木箱',position=v(0,0,0),rotation=v(0,18,0),scale=v(size,size,size))
    s=dict(id='c',name='等比例机位',start=0,target='',keys=[dict(frame=0,position=v(0,1.0*size,2.75*size),aim=c,focal=38,focus=2.8*size,aperture=16)])
    l=dict(id='check/studio/key',name='等比例主光',position=v(.9*size,1.4*size,1.4*size),intensity=1.5*size*size,
        radius=.3*size,range=6*size,previewPowerScale=1/(size*size),enabled=True,color=rgb(1,.9,.78))
    return dict(version=1,title='等比例片场',duration=2,fps=24,canvasWidth=320,canvasHeight=240,props=[sub],actors=[],shots=[s],lamps=[l],
        dialogue=[],stageCues=[],stage=dict(set='Studio',intensity=0,hour=12,seed=17,weather='Clear',rain=0,wind=0),look=dict(nodes=[],name='原色'))
facts={}
for size in [.5,2.]:
    doc=build(size);stem='半米组' if size<1 else '两米组';proj=out/(stem+'.director');proj.write_text(json.dumps(doc,ensure_ascii=False),'utf8')
    for kind in ['追踪','预览']:
        tag=out/(stem+kind);log=tag.with_suffix('.log')
        img=tag.with_suffix('.png');target=img if kind=='追踪' else tag.with_suffix('.mp4')
        cmd=[str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still' if kind=='追踪' else '--render',str(proj),str(target),'--width','320','--height','240','--samples','24']
        if subprocess.run(cmd,cwd=exe.parent).returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1200:])
        if kind=='预览':subprocess.run(['ffmpeg','-y','-v','error','-i',str(target),'-frames:v','1',str(img)],check=True)
        pixels=np.asarray(Image.open(img).convert('RGB'),dtype=float)[94:146,130:190]
        facts[stem+kind]=float(pixels.mean())
print(facts,flush=True)
assert abs(facts['半米组追踪']-facts['两米组追踪'])<4 and abs(facts['半米组预览']-facts['两米组预览'])<4,facts
(out/'尺寸实测.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
