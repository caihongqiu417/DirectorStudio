"""验证同一 GLB 的机身/三脚架可单独编辑，另一个实例继续使用作者材质。"""
import json,pathlib,subprocess,tempfile,shutil,os
import numpy as np
from PIL import Image
root=pathlib.Path(__file__).resolve().parents[1]
base=root/'Assets/StreamingAssets/Examples'
out=root/'Evidence/Art/Materials';out.mkdir(parents=True,exist_ok=True)
shutil.copytree(base/'Models',out/'Models',dirs_exist_ok=True)
exe=pathlib.Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
p=json.loads((base/'AntiqueCamera.director').read_text('utf-8'))
p['canvasWidth']=640;p['canvasHeight']=360
one=p['props'][0];two=dict(one)
one['position']=dict(x=-.64,y=0,z=0)
two.update(id='second',name='对照相机',position=dict(x=.64,y=0,z=0));p['props'].append(two)
k=p['shots'][0]['keys'][0]
k.update(position=dict(x=.03,y=1.54,z=3.48),aim=dict(x=0,y=1.36,z=0),focal=42,focus=3.48)
def run(name):
    file=out/(name+'.director');target=out/(name+'.png');log=out/(name+'.log');file.write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf8')
    pr=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(file),str(target),'--samples','24','--width','640','--frame','0'],cwd=exe.parent)
    if pr.returncode:raise RuntimeError(log.read_text('utf8',errors='replace')[-1500:])
    return np.asarray(Image.open(target)).astype(float)
orig=run('原始材质')
one['finishes']=[dict(slot='0 · camera',tint=dict(r=.25,g=.9,b=.40,a=1),metallic=.15,roughness=.37,keepPattern=False)]
repaint=run('单独修改机身')
delta=np.abs(orig[:,:,:3]-repaint[:,:,:3]).mean(axis=2)
facts={'左半画幅平均差':float(delta[:,:320].mean()),'右半画幅平均差':float(delta[:,320:].mean()),'差异大于5的像素数':int((delta>5).sum())}
# 静物光照有间接反弹，两半画面均允许出现来自另一件物体的反光。
assert max(facts['左半画幅平均差'],facts['右半画幅平均差'])>15*min(facts['左半画幅平均差'],facts['右半画幅平均差']) and facts['差异大于5的像素数']>500,facts
(out/'实例材质检验.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8');print(facts)
