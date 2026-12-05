"""核对路径、接触位置、倒拖及动画/路径追踪使用的动态几何。"""
from pathlib import Path
import sys,os,json,tempfile
import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'Tools/Verification/PoseTiming'))
from verify import private_player,command

stock,out=map(lambda p:Path(p).resolve(),sys.argv[1:3]);out.mkdir(parents=True,exist_ok=True)
def v(x,y,z):return dict(x=x,y=y,z=z)
doc=dict(version=1,title='交锋反馈试片',fps=24,duration=84,
         actors=[dict(id='a',name='甲',asset='Shino',position=v(0,0,0),yaw=0),dict(id='b',name='乙',asset='Sakurada',position=v(0,0,2.4),yaw=180)],
         shots=[dict(id='s',start=0,keys=[dict(frame=0,position=v(1.4,1.45,-1.3),aim=v(0,1.2,1),focal=40,focus=2.2,aperture=11)])],
         combatCues=[dict(id='c',start=1,launch=10,impact=32,recover=50,attacker='a',defender='b',projectile=True,reach=2.8,radius=.06,sourceJoint='RightHand',targetJoint='Chest',guardJoint='LeftHand',strength=.85)],
         stage=dict(set='Studio',weather='Clear',hour=13))
film=out/'反馈试片.director';film.write_text(json.dumps(doc,ensure_ascii=False),'utf8')
with tempfile.TemporaryDirectory(prefix='CombatFx-') as tmp:
    player=private_player(stock,Path(tmp),Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('CombatEffectsProbe.cs'))
    command(player,[film],out/'事件.log',dict(os.environ,COMBAT_VISUAL_QA=str(out)))
    rows=json.loads((out/'反馈事件.json').read_text('utf-8-sig'))['cases']
    proof=rows[:4]+[dict(name='飞行',frame=rows[0]['flightFrame'])]
    for row in proof:
        def image(path):return np.asarray(Image.open(path).convert('RGB')).astype('int16')
        n=row['name'];frame=row['frame'] if n=='飞行' else row['impactFrame']+2
        row['rasterPixels']=int((np.abs(image(out/(n+'.png'))-image(out/(n+'-off.png'))).max(axis=2)>12).sum())
        for variant in ['on','off']:
            name=n+'-'+variant
            command(player,['--trace-still',out/(name+'.director'),out/(name+'-trace.png'),'--frame',str(frame),'--width','640','--height','360','--samples','12','--bounces','2','--no-denoise'],out/(name+'.log'))
        row['pathPixels']=int((np.abs(image(out/(n+'-on-trace.png'))-image(out/(n+'-off-trace.png'))).max(axis=2)>12).sum())
        assert row['rasterPixels']>10 and row['pathPixels']>10,row
    (out/'实测.json').write_text(json.dumps(rows+[proof[-1]],indent=2,ensure_ascii=False),'utf8')
    print(rows)
