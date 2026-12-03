"""用同机位、同帧、同采样的静态工程校验场景物件与天气的独立逐帧结果。"""
import copy,json,os,shutil,subprocess
from pathlib import Path
from PIL import Image
import numpy as np
root=Path(__file__).resolve().parents[1];ex=root/'Assets/StreamingAssets/Examples'
out=root/'Evidence'/'SceneMotion';out.mkdir(parents=True,exist_ok=True)
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
def v(x,y,z):return dict(x=x,y=y,z=z)
src=json.loads((ex/'AntiqueCamera.director').read_text('utf8'))
shutil.copytree(ex/'Models',out/'Models',dirs_exist_ok=True)
def render(p,label,f):
    source=out/(label+'.director');im=out/(label+'.png');log=out/(label+'.log')
    source.write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf8')
    r=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(source),str(im),
                     '--frame',str(f),'--width','360','--samples','12'],cwd=exe.parent)
    if r.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1500:])
    return np.array(Image.open(im).convert('RGB'),dtype=float)
def mae(a,b):return float(np.abs(a-b).mean())
p=copy.deepcopy(src);p['title']='旧相机 · 可编辑转台';p['duration']=49
obj=p['props'][0];s0=obj['scale'];p['shutterAngle']=0
obj['motion']=[dict(frame=0,position=v(0,0,0),rotation=v(0,0,0),scale=s0,curve='Linear'),
               dict(frame=48,position=v(.16,0,0),rotation=v(0,360,0),scale=s0,curve='Linear')]
anim=render(p,'物件转台',12)
# 帧12为一整圈的四分之一，位置移动四分之一段。
control=copy.deepcopy(p);control['props'][0].update(motion=[],position=v(.04,0,0),rotation=v(0,90,0))
match=render(control,'九十度参照',12)
unchanged=render(src,'同帧未转动',12)
curve=copy.deepcopy(p)
keys=curve['props'][0]['motion']
keys[0].update(curve='Bezier',outHandle=v(.25,.5,0));keys[1]['inHandle']=v(-.12,.7,0)
art=render(curve,'曲线上的物件',24)
control=copy.deepcopy(curve)
control['props'][0].update(motion=[],position=v(.5*(.16)+.375*(.25-.12),.375*(.5+.7),0),rotation=v(0,180,0))
arc=render(control,'贝塞尔中点参照',24)
weather=copy.deepcopy(src)
weather['title']='棚内光照渐变';weather['stage'].update(set='Studio',weather='Clear',intensity=.18,hour=23,
   weatherKeys=[dict(frame=0,hour=23,power=.18,rain=0,wind=.05,smooth=False),dict(frame=24,hour=1,power=1.18,rain=0,wind=.75,smooth=False)])
weather['lamps']=[];weather_art=render(weather,'跨午夜的灯光',12)
control=copy.deepcopy(weather);control['stage'].update(weatherKeys=[],hour=0,intensity=.68,rain=0,wind=.4)
ref=render(control,'午夜参照',12)
day=copy.deepcopy(weather);day['stage'].update(weatherKeys=[],hour=12,intensity=.68)
day_img=render(day,'正午参照',12)
facts=dict(转台与九十度参照=mae(anim,match),转台与原物件=mae(anim,unchanged),空间曲线与解析位置=mae(art,arc),
          跨午夜与零点静态=mae(weather_art,ref),午夜与正午差异=mae(weather_art,day_img))
print(facts,flush=True)
assert max(facts[k] for k in ['转台与九十度参照','空间曲线与解析位置','跨午夜与零点静态'])<.16 and facts['转台与原物件']>2 and facts['午夜与正午差异']>3,facts
(out/'实测.json').write_text(json.dumps(facts,indent=2,ensure_ascii=False),'utf8')
