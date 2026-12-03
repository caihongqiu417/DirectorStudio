"""通过独立 Player 打开同一电影演员，检查按实例隐藏配件和保留其面部表演。"""
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]
player=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
source=player.parent/'DirectorStudio_Data/StreamingAssets/Examples'
out=root/'Evidence/OpenFilmCast/Parts'
out.mkdir(parents=True,exist_ok=True)
doc=json.loads((source/'ElliePerformance.director').read_text('utf8'))
actor=doc['actors'][0]
filename=actor['asset'].split(':')[-1]+'.glb'
model=source/'Models'/filename
(out/'Models').mkdir(exist_ok=True)
shutil.copy2(model,out/'Models'/filename)
data=model.read_bytes()
gltf=json.loads(data[20:20+struct.unpack_from('<I',data,12)[0]])
node=next(i for i,n in enumerate(gltf['nodes']) if n.get('name')=='Ellie earrings')
def photograph(name):
    scene=out/(name+'.director')
    scene.write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8')
    png=out/(name+'.png')
    subprocess.run([str(player),'-batchmode','-force-d3d11','-logFile',str(out/(name+'.log')),
                    '--trace-still',str(scene),str(png),'--width','480','--height','270',
                    '--samples','32','--frame','21'],cwd=player.parent,check=True,timeout=90)
    return np.asarray(Image.open(png).convert('RGB')).astype(int)
prior=photograph('佩戴耳环')
actor.update(partSource=actor['asset'], hiddenParts=[node])
after=photograph('卸下耳环')
actor['partSource']='another-asset'
other=photograph('保留另一模型的装扮')
purple=(prior[:,:,0]>100)&(prior[:,:,0]-prior[:,:,1]>30)&(prior[:,:,2]-prior[:,:,1]>30)
diff=np.abs(prior-after).mean(2)
assert (purple & (diff>18)).sum()>80
assert np.array_equal(prior,other)
facts=dict(部件节点=node,移除后变化的紫色像素=int((purple&(diff>18)).sum()),
           模型不匹配时的像素最大差=int(np.abs(prior-other).max()),表情帧=21)
(out/'演员部件实测.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
print(facts)
