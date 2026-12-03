"""从 Player 认可的三键路线制作可自由修改的普通 .director 作品。"""
import json
from pathlib import Path
root=Path(__file__).resolve().parents[2]
project=json.loads((root/'Evidence/Route/演员绕障.director').read_text(encoding='utf-8-sig'))
def xyz(x,y,z):return dict(x=x,y=y,z=z)
project.update(title='路线排练 · 绕过桌墙',duration=145)
lead,partner=project['actors']
lead['name']='行走演员';lead['path']=[k for k in lead['path'] if k['frame']<=120];lead['actions']=[]
lead['routePlanning'].update(originFrame=12,targetFrame=120,destination=dict(x=0,y=3))
partner.update(name='等候演员',asset='Shino',position=xyz(-.76,0,3.16),yaw=156)
project['shots']=[dict(id='route-overview',name='排练全景',start=0,target='',keys=[
    dict(frame=0,position=xyz(3.5,6.4,6.7),aim=xyz(0,.48,0),focal=34,focus=9.5,aperture=8,roll=0,ease=True)])]
project['stage'].update(hour=12.5,intensity=1.15)
project['lamps']=[dict(id='route-fill',name='桌边柔光',position=xyz(2.4,3.5,1.3),color=dict(r=.95,g=.87,b=.77,a=1),intensity=1.4,radius=.8,range=10,enabled=True)]
for prop in project['props']:
    prop['name']='斜桌' if prop['id']=='desk' else '斜墙'
file=root/'Assets/StreamingAssets/Examples/RouteStudy.director'
file.write_text(json.dumps(project,ensure_ascii=False,indent=2)+'\n','utf-8')
