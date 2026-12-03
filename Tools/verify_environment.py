"""用普通工程引用 RGBE 高光，逐像素检查旋转与一档曝光对线性辐射的影响。"""
import copy,hashlib,json,os,shutil,subprocess
from pathlib import Path
from PIL import Image
import numpy as np
from studio_panorama import write_hdr
root=Path(__file__).resolve().parents[1];out=root/'Evidence'/'Environment';(out/'Environments').mkdir(parents=True,exist_ok=True)
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
examples=root/'Assets/StreamingAssets/Examples'
src=json.loads((examples/'AntiqueCamera.director').read_text('utf8'))
def v(x,y,z):return dict(x=x,y=y,z=z)
def put_hdr(src,folder):
    name=hashlib.sha256(src.read_bytes()).hexdigest()+'.hdr'
    folder.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,folder/name)
    return 'Environments/'+name
def render(p,label,linear=False,width=224,spp=4):
    source=out/(label+'.director');img=out/(label+'.png');log=out/(label+'.log');raw=out/(label+'.f32')
    source.write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf8')
    cmd=[str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(source),str(img),'--width',str(width),'--samples',str(spp)]
    if linear:cmd+=['--dump-hdr',str(raw),'--no-denoise']
    r=subprocess.run(cmd,cwd=exe.parent)
    if r.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1600:])
    if not linear:return np.asarray(Image.open(img).convert('RGB'),dtype=float)
    values=np.fromfile(raw,dtype='<f4')
    # ReadLinearRadiance 写无头的线性 RGB float32，保持 GPU 像素顺序。
    pixels=values.reshape((width,width,3))
    return pixels[width//2-6:width//2+6,width//2-6:width//2+6,:3].mean(axis=(0,1))
cal=np.ones((64,128,3),dtype='float32')*.12;cal[:,45:82,:]=[6,.5,1];cal[:,0:20,:]=[.25,3,2];cal[:,108:,:]=[.25,3,2]
check=out/'标定.hdr';write_hdr(check,cal)
p=copy.deepcopy(src);p.update(props=[],lamps=[],look=dict(name='原色',nodes=[]),canvasWidth=224,canvasHeight=224,shutterAngle=0)
p['stage'].update(environment=put_hdr(check,out/'Environments'),environmentName='双色标定.hdr',environmentYaw=0,environmentEV=0,intensity=0)
p['shots'][0]['keys'][0].update(position=v(0,5,0),aim=v(0,6,1),focal=100,focus=2,aperture=16)
first=render(p,'读取线性高光',True)
p['stage']['environmentEV']=1
plus=render(p,'提高一档曝光',True)
p['stage'].update(environmentEV=0,environmentYaw=180)
turned=render(p,'全景转半圈',True)
facts=dict(原始RGB=first.tolist(),提高一档=plus.tolist(),旋转半圈=turned.tolist())
print(facts,flush=True)
assert np.max(np.abs(first-[6,.5,1]))<.07 and np.max(np.abs(plus-2*first))<.07 and np.max(np.abs(turned-[.25,3,2]))<.07,facts
(out/'HDR实测.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
art=copy.deepcopy(src);art['stage'].update(environment=put_hdr(root/'Assets/StreamingAssets/Studio/Softboxes.hdr',out/'Environments'),environmentName='条型柔光箱',environmentEV=-.7,environmentYaw=20)
art.update(textureDetail=2048,title='旧相机 · 柔光箱反射')
shutil.copytree(examples/'Models',out/'Models',dirs_exist_ok=True)
render(art,'柔光箱下的相机',False,640,64)
