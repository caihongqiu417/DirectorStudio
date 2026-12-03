"""真实客户端的竖幅 PNG/EXR、同画幅开关灯及输出像素实测。"""
import json, os, pathlib, subprocess, shutil
os.environ.setdefault('OPENCV_IO_ENABLE_OPENEXR','1')
import cv2
import numpy as np
from PIL import Image

root=pathlib.Path(__file__).resolve().parents[1]
out=root/'Evidence'/'Art';out.mkdir(exist_ok=True)
exe=root/'Build'/'Windows'/'DirectorStudio.exe'
base=json.loads((root/'Evidence'/'Stage'/'RainShelter.director').read_text('utf-8'))
base.update(title='灯下的绘师',canvasWidth=720,canvasHeight=1080,pictureSamples=48,movieSamples=32,rayBounces=5)
actor=base['actors'][0];actor.update(asset='HarborScholar',name='闻绫')
actor['face']=[dict(frame=0,smile=.07,brow=.04,blink=0,mouth=0,lookAt='@camera',eyesOnly=True,eyeYaw=-3,eyePitch=0)]
for key in base['shots'][0]['keys']:
    key.update(focal=43,aperture=4,focus=4.0)
    key['aim']['x']=-1.93;key['aim']['y']=1.27
base['look']=dict(name='灯下暖肤',protectSkin=.78,atmosphere=.12,environmentEV=0,airDensity=.006,
    shadow=dict(r=.48,g=.51,b=.62,a=1),highlight=dict(r=.88,g=.75,b=.57,a=1),
    airTint=dict(r=.47,g=.52,b=.56,a=1),nodes=[dict(kind='Split',amount=.16,enabled=True)])
def lamp(id,pos,tint,power,radius):
    return dict(id=id,name=id,position=dict(zip('xyz',pos)),color=dict(zip('rgba',[*tint,1])),intensity=power,radius=radius,range=12,enabled=True,start=0,end=0)
base['lamps']=[lamp('窗外补光',(-1.6,2.35,-.4),(.74,.85,1),1.65,.75),
               lamp('灯笼反光',(-2.8,1.3,.7),(1,.67,.38),1.15,.35),
               lamp('肩线',(-2.6,2.2,2.7),(.66,.8,1),1.85,.32)]
def save(doc,file):file.write_text(json.dumps(doc,indent=2,ensure_ascii=False),'utf8')
project=out/'灯下的绘师.director';save(base,project)
def render(file,target,spp,width,hdr=None,raw=False):
    if os.environ.get("DIRECTOR_RESUME_PICTURES")=="1" and target.exists():return
    args=[str(exe),'-batchmode','-force-d3d11','-logFile',str(target)+'.log','--trace-still',str(file),str(target),'--width',str(width),'--samples',str(spp),'--frame','0']
    if hdr:args+=['--dump-hdr',str(hdr)]
    if raw:args+=['--no-denoise']
    pr=subprocess.run(args,cwd=exe.parent)
    if pr.returncode!=0:raise RuntimeError(pathlib.Path(str(target)+'.log').read_text('utf8',errors='replace')[-1300:])
    print(target.name,flush=True)
render(project,out/'灯下的绘师.png',48,720)
render(project,out/'工作光照.exr',8,320,out/'raw.f32',True)
light=cv2.imdecode(np.frombuffer((out/'工作光照.exr').read_bytes(),np.uint8),cv2.IMREAD_UNCHANGED)
assert light is not None and light.shape[:2]==(480,320)
rgb=light[:,:,:3][:,:,::-1];original=np.fromfile(out/'raw.f32',dtype='float32').reshape(480,320,3)
error=min(float(np.abs(rgb-original).mean()),float(np.abs(rgb-original[::-1]).mean()))
assert error < .001 and float(rgb.max())>1
frame=np.asarray(Image.open(out/'灯下的绘师.png').convert('RGB'))
assert frame.shape==(1080,720,3)
render(project,out/'开灯.png',12,320)
base['lamps'][0]['enabled']=False;base['lamps'][1]['enabled']=False;base['lamps'][2]['enabled']=False
test=out/'关灯对照.director';save(base,test);render(test,out/'关灯.png',12,320)
a=np.asarray(Image.open(out/'开灯.png')).astype(float);b=np.asarray(Image.open(out/'关灯.png')).astype(float)
diff=float(np.abs(a-b).mean());assert diff>1
facts={'PNG像素':[720,1080],'EXR像素':[320,480],'EXR最高线性值':float(rgb.max()),'EXR与路径追踪辐亮度平均误差':error,'同机位仅开关三灯的RGB平均差':diff}
(out/'静帧实测.json').write_text(json.dumps(facts,indent=2,ensure_ascii=False),'utf8');print(facts,flush=True)
