"""Windows Player 实际测量快门对移动角色、运镜、静止构图和切点的影响。"""
import json,os,pathlib,subprocess
import numpy as np
from PIL import Image
root=pathlib.Path(__file__).resolve().parents[1]
exe=pathlib.Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
out=root/'Evidence'/'Motion';out.mkdir(exist_ok=True)
def v(x,y,z):return dict(x=x,y=y,z=z)
def key(f,x=0):return dict(frame=f,position=v(x,1,-4),aim=v(x,1,0),focal=45,focus=4,aperture=16,ease=False)
def shot(first):return dict(id='s'+str(first),name='机位',start=first,keys=[key(first)])
p=dict(version=1,title='快门检验',fps=24,duration=4,canvasWidth=480,canvasHeight=270,actors=[dict(id='a',name='演员',asset='Sakurada',position=v(-.6,0,0),yaw=180,path=[],face=[],actions=[])],stage=dict(set='Studio',seed=2,hour=14,weather='Clear',intensity=1,wind=0,rain=0),shots=[shot(0)],dialogue=[],props=[],stageCues=[])
def run(label,angle):
    p['shutterAngle']=angle
    src=out/(label+'.director');dst=out/(label+'.png');log=out/(label+'.log');src.write_text(json.dumps(p,ensure_ascii=False),'utf8')
    result=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(src),str(dst),'--frame','1','--width','480','--samples','32','--no-denoise'],cwd=exe.parent)
    if result.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1500:])
    return np.asarray(Image.open(dst)).astype(float)
def delta(a,b):return float(abs(a-b).mean())
actor=p['actors'][0]
actor['path']=[dict(frame=1,position=v(-.6,0,0),yaw=180),dict(frame=2,position=v(.6,0,0),yaw=180)]
sharp=run('移动角色-冻结',0);half=run('移动角色-180度',180);full=run('移动角色-360度',360)
p['shots'].append(shot(2))
cut=run('切镜前一帧',360)
p['shots']=p['shots'][:1];p['actors']=[]
empty=run('空场冻结',0);hold=run('空场快门',360)
p['actors']=[actor];actor['path']=[]
p['shots'][0]['keys']=[key(1,0),key(2,.9)]
camsharp=run('运镜冻结',0);camera=run('运镜180度',180)
values={'移动人物180度MAE':delta(sharp,half),'移动人物360度MAE':delta(sharp,full),'不同快门MAE':delta(half,full),'无跨切点取样MAE':delta(cut,sharp),'完全静态MAE':delta(empty,hold),'只动摄影机MAE':delta(camsharp,camera)}
print(values,flush=True);(out/'快门实测.json').write_text(json.dumps(values,ensure_ascii=False,indent=2),'utf8')
assert values['移动人物180度MAE']>1 and values['不同快门MAE']>1 and values['只动摄影机MAE']>1 and values['无跨切点取样MAE']<.02 and values['完全静态MAE']<.02
