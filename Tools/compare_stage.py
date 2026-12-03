"""同一导演工程用于逐镜比较预览、单反弹和多反弹。"""
import json, math, pathlib, uuid
root=pathlib.Path(__file__).resolve().parent.parent
out=root/'Evidence'
def vec(x,y,z):return dict(x=x,y=y,z=z)
def key(f,pos,aim,lens,focus,ap=4):
    return dict(frame=f,position=vec(*pos),aim=vec(*aim),focal=lens,focus=focus,aperture=ap,ease=True,roll=0)
def move(f,x,z,yaw):return dict(frame=f,position=vec(x,0,z),yaw=yaw,ease=True)
def face(f,smile,brow,blink,mouth,target):
    return dict(frame=f,smile=smile,brow=brow,blink=blink,mouth=mouth,lookAt=target)
def actor(id,asset,x,z,yaw):
    return dict(id=id,name='旅人' if id=='a' else '引路人',asset=asset,position=vec(x,0,z),yaw=yaw,path=[],actions=[],face=[])
def shot(id,name,start,keys):return dict(id=id,name=name,start=start,target='',keys=keys)
def doc():
    a=actor('a','Sakurada',-.62,.15,155);b=actor('b','Shino',.8,.4,-130)
    return dict(version=1,title='海岬 · 等候',duration=120,fps=24,actors=[a,b],shots=[
        shot('wide','岸边的两人',0,[key(0,(2.55,1.38,-5.5),(0,1.10,.45),32,6.1),key(49,(2.25,1.42,-4.95),(0,1.11,.4),35,5.7)]),
        shot('close','抬眼',50,[key(50,(-.29,1.74,-1.47),(-.62,1.72,.15),63,1.66,4),key(85,(-.33,1.72,-1.39),(-.62,1.70,.15),62,1.56,4)]),
        shot('reply','回望',86,[key(86,(.08,1.52,-1.34),(.8,1.48,.4),60,1.95)])],
        stage=dict(set='Harbor',weather='Dusk',seed=17,hour=17.2,intensity=1,rain=0,wind=.2),
        stageCues=[],props=[],dialogue=[dict(id='speech',actor='a',start=53,length=32,text='你也在等潮水？',audio='')])
p=doc()
p['actors'][0]['face']=[face(0,0,.05,0,0,''),face(55,.2,.3,0,.2,''),face(73,.58,.2,.06,.15,''),face(88,.12,0,0,0,'b')]
p['actors'][1]['face']=[face(0,0,0,0,0,''),face(90,.1,.4,.02,0,'a'),face(119,.52,.08,0,.12,'a')]
(out/'coastal-reference.director').write_text(json.dumps(p,ensure_ascii=False,indent=2),'utf-8')
