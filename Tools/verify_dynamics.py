"""在同一帧比较匀速、动作时间重映射以及具有相同源时间的对照。"""
import copy,json,os,pathlib,subprocess
import numpy as np
from PIL import Image,ImageDraw,ImageFont
root=pathlib.Path(__file__).resolve().parents[1];out=root/'Evidence'/'Motion';out.mkdir(exist_ok=True)
exe=pathlib.Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
def v(x,y,z):return dict(x=x,y=y,z=z)
def rgb(r,g,b):return dict(r=r,g=g,b=b,a=1)
p=json.loads((root/'Assets/StreamingAssets/Examples/HarborLetter.director').read_text('utf8'))
p.update(title='蓄力与释放 · 动作时间曲线',duration=48,canvasWidth=640,canvasHeight=360,shutterAngle=0)
p['actors']=p['actors'][:1];act=p['actors'][0]
act.update(asset='HarborScholar',name='闻绫',position=v(0,0,0),yaw=0,path=[],face=[],poses=[])
cue=dict(clip='Cheer',start=0,length=33,speed=1,sourceSeconds=0,blend=0,upperBody=False,timing=[])
act['actions']=[cue]
p['stage']=dict(set='Studio',weather='Clear',intensity=.36,hour=17,seed=6,wind=0,rain=0)
p['look']=dict(name='原色',nodes=[],atmosphere=0)
p['dialogue']=[]
p['shots']=[dict(id='s',name='正面中景',start=0,target='',keys=[dict(frame=0,position=v(.13,1.33,2.22),aim=v(0,1.15,0),focal=38,focus=2.22,aperture=8,ease=True)])]
p['lamps']=[dict(id='light',name='柔光',position=v(-1.4,2.5,1.5),color=rgb(1,.87,.75),intensity=3.2,radius=.65,range=12,enabled=True)]
def render(doc,name):
    file=out/(name+'.director');image=out/(name+'.png');log=out/(name+'.log')
    file.write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8')
    r=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(file),str(image),'--frame','16','--width','480','--samples','16'],cwd=exe.parent)
    if r.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1200:])
    return np.asarray(Image.open(image)).astype(float)
normal=render(p,'动作匀速')
# 正中间的控制点准确落在源动作 1/4 处，第 16 帧应等价于匀速的第 8 源帧。
cue['timing']=[dict(time=.5,source=.25),dict(time=.62,source=.25),dict(time=.82,source=.85)]
timed=render(p,'蓄力与释放')
cue['timing']=[];cue['speed']=.5
expected=render(p,'源时间校准')
facts={'第16帧与原匀速输出差':float(np.abs(normal-timed).mean()),'与同源姿势输出差':float(np.abs(expected-timed).mean())}
assert facts['第16帧与原匀速输出差']>.1 and facts['与同源姿势输出差']<.025,facts
(out/'动作时间检验.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
print(facts)
