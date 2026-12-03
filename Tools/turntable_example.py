"""从工程中已授权的静物建立可编辑转台，使用随客户端分发的原创 HDR。"""
import hashlib,json,shutil
from pathlib import Path
root=Path(__file__).resolve().parents[1];ex=root/'Assets/StreamingAssets/Examples'
doc=json.loads((ex/'AntiqueCamera.director').read_text('utf8'));props=doc['props'];p=props[0]
hdr=root/'Assets/StreamingAssets/Studio/Softboxes.hdr';digest=hashlib.sha256(hdr.read_bytes()).hexdigest()
uri='Environments/'+digest+'.hdr';(ex/uri).parent.mkdir(exist_ok=True);shutil.copyfile(hdr,ex/uri)
doc['stage'].update(environment=uri,environmentName='条型柔光箱',environmentYaw=20,environmentEV=-.7)
doc.update(title='柔光箱转台 · 物件动效',duration=97,textureDetail=2048,shutterAngle=90)
p['motion']=[dict(frame=f,position=p['position'],rotation=dict(x=0,y=y,z=0),scale=p['scale'],curve='Smooth') for f,y in [(0,0),(48,160),(96,360)]]
(ex/'SoftboxTurntable.director').write_text(json.dumps(doc,indent=2,ensure_ascii=False),'utf8')
