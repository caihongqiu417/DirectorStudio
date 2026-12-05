"""用发行版的两位开放电影演员从平地交接起步，比较前倾、补步和导演安排的落空。"""
import json
import os
from pathlib import Path
import runpy
import tempfile
from zipfile import ZipFile

import numpy as np

root=Path(__file__).resolve().parents[3]
qa=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
out=root/'Evidence/HandoffBody'
out.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(prefix='DirectorTransfer-') as tmp:
    work=Path(tmp)
    with ZipFile(next((root/'Tools/Guide/练习作品').glob('*Sintel*.directorpack'))) as package:
        package.extractall(work)
    film=json.loads((work/'project.director').read_text('utf-8-sig'))
    a,b=film['actors']
    for actor,x,yaw in [(a,-.51,80),(b,.51,-80)]:
        actor.update(position=dict(x=x,y=0,z=0),yaw=yaw,path=[],actions=[],poses=[],face=[])
    q=dict(id='pass',prop='parcel',giver=a['id'],giverHand='Left',receiver=b['id'],receiverHand='Right',
           carryStart=0,frame=24,carryEnd=45,approach=18,release=15,tolerance=.018,
           separateGrips=True,gripLocal=dict(x=-.38,y=.1,z=0),receiverGripLocal=dict(x=.38,y=.1,z=0))
    film['props']=[dict(id='parcel',asset='Crate',scale=dict(x=.16,y=.15,z=.1))]
    film.update(handoffs=[q],duration=52)
    project=work/'两人递物.director'
    qa['write'](project,film)
    player=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',work,
        Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('HandoffBodyProbe.cs'))
    qa['command'](player,[project],out/'player.log',dict(os.environ,HANDOFF_ROWS=str(out/'rows.json')))

report=json.loads((out/'rows.json').read_text('utf-8'))
rows=report['rows']
samples={(r['mode'],r['frame'],r['back']):r for r in rows}
def vec(r,name):
    return np.array(list(r[name].values()))
def delta(a,b,name):
    return np.linalg.norm(vec(a,name)-vec(b,name))
metrics={}
for mode in ('base','lean','miss','apart','step','far','surface','stepSurface'):
    contact=samples[mode,24,False];start=samples[mode,0,False]
    data=[r for r in rows if r['mode']==mode and not r['back']]
    max_reverse=max(delta(r,samples[mode,r['frame'],True],j) for r in data for j in ('pelvis','leftFoot','rightFoot','giverPalm','receiverPalm'))
    max_bone=max(abs(r[j]-start[j]) for r in data for j in ('thigh','shin'))
    metrics[mode]=dict(owner=contact['owner'],errorMM=contact['error']*1000,pelvisMM=delta(contact,start,'pelvis')*1000,
        footMM=[delta(contact,start,j)*1000 for j in ('leftFoot','rightFoot')],
        maxReverseMM=max_reverse*1000,boneChangeMM=max_bone*1000)
    assert max_reverse<.0002 and max_bone<.0002,(mode,metrics[mode])
metrics['release']={k:v for k,v in report.items() if k!='rows'}
assert report['releasePositionErrorMM']<.2 and report['releaseVelocityError']<.0002 and report['releaseAngleError']<.06
assert report['angularSpeed']>.001
print(json.dumps(metrics,indent=2))
(out/'measures.json').write_text(json.dumps(metrics,indent=2),'utf-8')
assert metrics['lean']['owner']==b['id'] and metrics['lean']['pelvisMM']>10
assert max(metrics['lean']['footMM'])<1
assert metrics['miss']['owner']==a['id'] and metrics['far']['owner']==a['id']
assert max(metrics['step']['footMM'])>25 and min(metrics['step']['footMM'])<1
assert metrics['apart']['owner']==a['id'] and metrics['step']['owner']==b['id']
assert all(metrics[m]['owner']==b['id'] for m in ('surface','stepSurface'))
