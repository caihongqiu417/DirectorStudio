"""把实际验证的镜头及参考图写入播放器的可编辑示例库。"""
from pathlib import Path
import hashlib
import json
import shutil

root=Path(__file__).resolve().parents[1]
source=root/'Evidence'
dest=root/'Assets'/'StreamingAssets'/'Examples'
dest.mkdir(exist_ok=True)
media=dest/'LookMedia'
media.mkdir(exist_ok=True)
project=json.loads((source/'Looks'/'海港来信.director').read_text('utf-8'))
reference=(source/'Stage'/'Harbor-day-raster.png').read_bytes()
key=hashlib.sha256(reference).hexdigest()+'.img'
(media/key).write_bytes(reference)
look=project['look']
look['reference']='LookMedia/'+key
workflow=root/'Assets'/'StreamingAssets'/'Workflows'/'reference-softlight.json'
look['workflowJson']=workflow.read_text('utf-8')
look['workflowName']=workflow.name
look['referenceNote']='港湾实机日景 · 4 个节点 · 柔光参考'
project['actors'][0].update(asset='casting:Einar',yaw=138)
project['actors'][1]['asset']=''
project['shots'][-1]['name']='听画外答话'
project['dialogue'].append(dict(id='reply-offscreen',actor='b',text='我在等船灯。',start=87,length=30,audio=''))
for shot in project['shots'][1:]:
    shot['target']=project['actors'][0]['id']
    for camera in shot['keys']:
        camera['targetOffset']=dict(x=0,y=-.065,z=0)
        camera['focal']=52
(dest/'HarborLetter.director').write_text(json.dumps(project,ensure_ascii=False,indent=2),'utf-8')
for name in ['Tidewatch','RainShelter']:
    shutil.copyfile(source/'Stage'/(name+'.director'),dest/(name+'.director'))

pair=json.loads((source/'coastal-reference.director').read_text('utf-8'))
pair['title']='归潮 · 双人对话'
pair['look']=look
pair['actors'][0]['name']='樱田'
pair['actors'][1]['name']='志乃'
for shot in pair['shots']:
    if shot['start']==86:shot['keys'][0]['aim']['y']=1.49
(dest/'PairedCast.director').write_text(json.dumps(pair,ensure_ascii=False,indent=2),'utf-8')
