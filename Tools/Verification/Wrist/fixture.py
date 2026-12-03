"""在测试目录建立可移动的导演工程。参数是有真实肩肘腕层级的原始 CC0 Sakurada VRM GLB。"""
import hashlib,json,shutil,sys
from pathlib import Path
root=Path(__file__).resolve().parents[3];src=Path(sys.argv[1]);out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
digest=hashlib.sha256(src.read_bytes()).hexdigest();model='castglb:'+digest
(out/'Models').mkdir(exist_ok=True);shutil.copyfile(src,out/'Models'/(digest+'.glb'))
v=lambda x,y,z:dict(x=x,y=y,z=z)
doc=json.loads((root/'Assets/StreamingAssets/Examples/MandarinLipStudy.director').read_text(encoding='utf-8-sig'))
doc.update(title='导入演员 · 摆腕校对',fps=24,duration=72,dialogue=[],boards=[],props=[],contacts=[],handoffs=[],lamps=[])
a=doc['actors'][0];a.update(id='vrm',asset=model,name='原始 VRoid',yaw=0,path=[],actions=[],poses=[])
doc['importedCast']=[dict(asset=model,name='Sakurada Fumiriya',sourceName='pixiv · CC0 · 原始 VRM',scale=1,yaw=0,idle='(none)',walk='(none)',run='(none)',joints=[],faces=[])]
cam=doc['shots'][0];cam.update(name='摆腕全景',target='');cam['keys']=[dict(frame=0,position=v(0,1.12,-3.02),aim=v(0,1.1,0),focal=37,focus=3,aperture=8,roll=0)]
(out/'摆腕校对.director').write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf-8')
print(out/'摆腕校对.director')
