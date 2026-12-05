"""Run Einar through the real StagePlayback path on identical flat, rough and steep routes."""
import json
import os
import runpy
import shutil
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np

root=Path(__file__).resolve().parents[3]
check=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
out=root/'Evidence/TerrainMocap'
out.mkdir(exist_ok=True,parents=True)
v=check['v']
source=root/'Assets/StreamingAssets/Casting/Einar/Einar.glb'
preset=json.loads(source.with_suffix('.json').read_text('utf8'))
for name in ('Models','Motions'): (out/name).mkdir(exist_ok=True)
shutil.copyfile(source,out/'Models'/(preset['asset'][8:]+'.glb'))
bank=root/'Assets/StreamingAssets/Locomotion'
catalog=json.loads((bank/'catalog.json').read_text('utf8'))
motions=[]
for m in catalog['motions']:
    motions.append({**m,'joints':catalog['joints']})
    shutil.copyfile(bank/m['file'],out/'Motions'/(m['asset'][4:]+'.bvh'))
doc=dict(title='Einar 地形选样',version=1,duration=64,fps=24,importedCast=[preset],importedMotions=motions,
    actors=[dict(id='einar',name='Einar',asset=preset['asset'],position=v(0,0,-1.6),motionMatching=True,terrainFollow=True,
            path=[dict(frame=0,position=v(0,0,-1.6)),dict(frame=48,position=v(0,0,1.25))])],
    stage=dict(set='Terrain',terrain=dict(centerX=0,centerZ=0,width=6,depth=6,baseY=0,relief=0,ridge=0,
                    strokes=[dict(operation='raise',x=0,z=.3,radius=2.2,strength=.83)])),
    shots=[dict(id='front',name='地形走位',start=0,keys=[dict(frame=0,position=v(1.5,1.2,3),aim=v(0,.8,0),focal=42,aperture=12,focus=3)])])
project=out/'地形走位.director';check['write'](project,doc)
work=Path(tempfile.mkdtemp(prefix='EinarTerrainQA-'))
exe=check['private_player'](root/'Build/Windows/DirectorStudio.exe',work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('TerrainMocapProbe.cs'))
outdata=out/'rows.json';check['command'](exe,[project],out/'Player.log',dict(os.environ,GAIT_REPORT=str(outdata)))
rows=json.loads(outdata.read_text('utf-8-sig'))['rows']
r={(s['mode'],s['frame'],s['backwards']):s for s in rows}
def xyz(d):return np.array([d[k] for k in 'xyz'])
report={}
def angle(a,b):
    x=np.array(list(a.values()));y=np.array(list(b.values()))
    return np.degrees(2*np.arccos(np.clip(abs(x@y)/(np.linalg.norm(x)*np.linalg.norm(y)),0,1)))
for mode in ('flat','rough','steps','manual','off','armBVH','armOnly'):
    clips={};err=0.
    for f in range(49):
        s=r[mode,f,False];b=r[mode,f,True]
        clips[s['clip']]=clips.get(s['clip'],0)+1
        assert (s['source'],s['clip'])==(b['source'],b['clip'])
        err=max(err,float(np.linalg.norm(xyz(s['leftFoot'])-xyz(b['leftFoot']))*1000))
    report[mode]=dict(clips=clips,maxReverseFootDeltaMm=err)
    assert err<.1
report['sameRouteFlatVsSteepShinDegreesAt9']=angle(r['flat',9,False]['shin'],r['steps',9,False]['shin'])
report['fullManualOverrideMaxArmDeltaDegrees']=max(angle(r['manual',f,False]['arm'],r['off',f,False]['arm']) for f in range(49))
report['rightArmBvhLocalRotationDeltaDegrees']=max(angle(r['armBVH',f,False]['localArm'],r['armOnly',f,False]['localArm']) for f in range(49))
report['rightArmBvhBaseFootDifferenceMm']=max(float(np.linalg.norm(xyz(r['armBVH',f,False]['leftFoot'])-xyz(r['flat',f,False]['leftFoot']))*1000) for f in range(49))
assert report['rightArmBvhLocalRotationDeltaDegrees']<.1 and report['rightArmBvhBaseFootDifferenceMm']<.1
assert report['fullManualOverrideMaxArmDeltaDegrees']<.1
assert r['manual',9,False]['manual'] and report['sameRouteFlatVsSteepShinDegreesAt9']>2
assert r['rough',9,False]['clip']!=r['flat',9,False]['clip']!=r['steps',9,False]['clip']
check['write'](out/'result.json',report)
print(json.dumps(report,ensure_ascii=False,indent=2))

sheet=Image.new('RGB',(1088,362),'#182029')
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',17)
draw=ImageDraw.Draw(sheet)
for i,(mode,title) in enumerate([('flat','平地'),('steps','陡坡')]):
    im=Image.open(out/(mode+'9.png')).convert('RGB')
    sheet.paste(im,(544*i,0))
    record=r[mode,9,False]
    draw.text((11+544*i,315),f"{title}  ·  {record['clip']}  ·  源第 {record['source']} 帧",font=font,fill='white')
sheet.save(out/'Einar-同帧地形选样.jpg',quality=95)
