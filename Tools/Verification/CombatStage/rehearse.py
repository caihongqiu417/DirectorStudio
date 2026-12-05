"""在开放电影演员原件上排一场 600 帧的湿码头双人技能戏，使用正式作品数据与播放器。"""
import argparse
import json
import math
import os
from pathlib import Path
import runpy
import shutil
import tempfile
from zipfile import ZipFile

root=Path(__file__).resolve().parents[3]
qa=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
out=root/'Evidence/CombatStage'
out.mkdir(exist_ok=True)
v=qa['v']
def move(f,x,y,z,angle):
    return dict(frame=f,position=v(x,y,z),yaw=angle)
def shot(label,start,cam,endcam,subject,focal,endFrame,focus=None,endFocus=None):
    distance=math.dist(cam,subject)
    def key(f,p,focus):
        return dict(frame=f,position=v(*p),aim=v(*subject),focal=focal,focus=focus,aperture=4.5,ease=True)
    return dict(id='cam-'+str(start),name=label,start=start,keys=[key(start,cam,focus or distance),key(endFrame,endcam,endFocus or math.dist(endcam,subject))])
def event(name,attacker,defender,start,launch,impact,recover,ranged,reach,block=False):
    return dict(id=name,attacker=attacker,defender=defender,sourceJoint='RightHand',guardJoint='LeftHand',
        targetJoint='Chest',start=start,launch=launch,impact=impact,recover=recover,projectile=ranged,
        reach=reach,arcHeight=.055 if ranged else 0,aimOffset=v(0,0,0),radius=.12,strength=.9,block=block)
def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--render',action='store_true')
    ap.add_argument('--walk-surface',action='store_true')
    args=ap.parse_args()
    folder=out/('踏面版' if args.walk_surface else '人工高程版')
    folder.mkdir(exist_ok=True)
    with ZipFile(next((root/'Tools/Guide/练习作品').glob('*Sintel*.directorpack'))) as pack:
        pack.extractall(folder)
    source=folder/'project.director'
    d=json.loads(source.read_text('utf-8-sig'))
    d.update(title='潮台 · 雨后对演',duration=600,fps=24,canvasWidth=1280,canvasHeight=720,
        stage=dict(set='Harbor',weather='Rain',hour=16.6,intensity=.87,rain=.16,wind=.32,seed=17,
            weatherKeys=[dict(frame=0,hour=16.6,power=.87,rain=.16,wind=.32),dict(frame=240,hour=17.3,power=.95,rain=.03,wind=.36),
                         dict(frame=599,hour=17.5,power=.94,rain=0,wind=.21)]))
    a,b=d['actors'];aid=a['id'];bid=b['id']
    a.update(position=v(2.80,0,6.2),yaw=0,face=[],motionMatching=True,terrainFollow=args.walk_surface,
        path=[move(0,2.80,0,6.2,0),move(48,2.80,0,9.0,0)])
    def elevation(h):return 0 if args.walk_surface else h
    for i in range(4):
        a['path'].append(move(54+8*i,2.80,elevation((i+1)*.11),9.3+i*.42,0))
    a['path']+= [move(102,2.85,elevation(.44),11.65,72),move(118,2.90,elevation(.44),11.7,90),
                 move(596,2.90,elevation(.44),11.7,90)]
    b.update(position=v(4.67,elevation(.44),11.70),yaw=-90,face=[],motionMatching=True,terrainFollow=args.walk_surface,
        path=[move(0,4.67,elevation(.44),11.7,-90),move(153,4.67,elevation(.44),11.7,-90),
              move(194,3.50,elevation(.44),11.70,-90),move(250,3.50,elevation(.44),11.70,-90),
              move(310,4.12,elevation(.44),11.70,-90),move(334,4.12,elevation(.44),11.7,-90),
              move(347,4.12,elevation(.44),10.92,-87),move(405,4.12,elevation(.44),10.98,-90),
              move(455,4.12,elevation(.44),11.76,2),move(599,4.12,elevation(.44),11.76,2)])
    def look(frame,target,delay=4):return dict(id='gaze-'+str(frame),target=target,frame=frame,shiftFrames=3,headDelayFrames=delay,headFrames=11)
    a['gaze']=[look(90,bid),look(456,''),look(538,bid)];b['gaze']=[look(55,aid),look(424,''),look(558,aid)]
    for actor in (a,b):actor['actions']=[];actor['poses']=[]
    d['publication']['author']='Director Studio'
    d['publication']['credits']+='\n动捕步态来自 CMU Graphics Lab Motion Capture Database（NSF EIA-0196217），BVH 整理由 EntVista Studio 提供。技能与反应动作由 Kay Lousberg 的 KayKit Adventurers 动作转换（CC0 1.0）。各条动作的来源、版本与授权可在动作详情中查阅。'
    d['publication']['description']='湿码头的可编辑机位、双人走位、近身格挡与弧形技能。第 334 帧后改 Sintel 的走位可重算擦过。'
    d['props']=[]
    def deck(name,x,y,z,sx,sz):
        return dict(id=name,name=name,asset='FloorTile',position=v(x,y,z),scale=v(sx,1,sz),walkSurface=True)
    for i in range(4):d['props'].append(deck('木阶 '+str(i+1),3.18,(i+1)*.11,9.3+i*.42,.96,.21))
    d['props']+=[deck('潮台',3.77,.44,11.52,1.51,.78)]
    d['lamps']=[dict(id='soft',name='岸上反光',position=v(4.0,3.9,13.8),color=dict(r=.91,g=.82,b=.65,a=1),
                     intensity=2,range=8,radius=1.2)]
    d['shots']=[
        shot('雨后木阶 · 随行',0,(7.4,2.15,7.1),(7.05,2.28,10.9),(2.88,1.05,6.65),31,109),
        shot('双人侧面 · 第一次出手',110,(3.4,2.12,15.9),(3.6,1.72,15.2),(3.73,1.61,11.68),39,183),
        shot('逆向反应 · 近身格挡',184,(2.5,2.25,14.25),(3.0,1.89,14.80),(3.48,1.71,11.65),46,270),
        shot('二人全身 · 错身',271,(3.56,1.98,16.6),(4.02,2.15,16.45),(3.55,1.42,11.50),40,404),
        shot('迎风转身 · 甩向海面',405,(6.86,2.65,12.80),(6.10,2.49,13.43),(3.92,1.55,11.74),35,476),
        shot('破水 · 从光迹拉焦',477,(6.48,1.36,14.52),(6.04,1.04,14.75),(4.63,-.42,15.85),38,515,1.25,2.30),
        shot('余波 · 留在潮台的两人',536,(7.2,2.24,16.08),(6.64,2.19,15.6),(3.73,1.52,11.65),37,599)]
    d['shots'][0]['keys'][-1]['aim']=v(2.9,1.38,11.56)
    d['combatCues']=[
        event('潮光',aid,bid,100,132,163,191,True,2.8),
        event('迎手',bid,aid,195,215,239,279,False,1.42,True),
        event('掠影',aid,bid,290,334,380,408,True,2.75),
        event('落潮',bid,aid,430,472,515,541,True,4.6)]
    d['combatCues'][3].update(aimOffset=v(.18,-2.76,-.15),arcHeight=.49)
    # 演员的基础动作、事件触发后的受击和场内的躲闪分别保留。修改躲闪关键帧可重新命中。
    d['combatCues'][0].update(start=118,launch=132)
    d['combatCues'][1].update(start=212,launch=220,impact=236,radius=.055,reach=.055)
    d['combatCues'][2].update(start=319)
    d['combatCues'][3].update(start=458)
    # 预制路线与高程用同一坐标。表演节奏和相机都保存在普通轨道中。
    catalog=json.loads((root/'Assets/StreamingAssets/Locomotion/catalog.json').read_text('utf-8-sig'))
    d['importedMotions']=[]
    (folder/'Motions').mkdir(exist_ok=True)
    for m in catalog['motions']:
        d['importedMotions'].append(dict(m,joints=catalog['joints']))
        shutil.copyfile(root/'Assets/StreamingAssets/Locomotion'/m['file'],folder/'Motions'/(m['asset'][4:]+'.bvh'))
    motionDir=root/'Assets/StreamingAssets/Examples/Motions'
    library={row['role']:row['motion'] for row in json.loads((motionDir/'combat.json').read_text('utf-8-sig'))['moves']}
    def use(role):
        m=library[role]
        if m not in d['importedMotions']:
            d['importedMotions'].append(m)
            file=m['asset'][4:]+'.bvh'
            shutil.copyfile(motionDir/file,folder/'Motions'/file)
        return m['asset']
    for cue,sourceRole,reactionRole in zip(d['combatCues'],['cast','counter','cast','cast'],['hit','blockHit','hit','hitHeavy']):
        cue['sourceClip']=use(sourceRole);cue['reactionClip']=use(reactionRole)
    # 回收手臂、后撤时的上身戒备和短促眨眼也在普通轨道中。导演能单独改每一段。
    def brace(start,length,speed):
        return dict(clip=use('block'),start=start,length=length,blend=5,speed=speed,upperBody=True)
    a['actions']=[brace(140,45,.42),brace(265,42,.44),brace(348,42,.49)]
    b['actions']=[brace(97,40,.52),brace(253,45,.45),dict(clip=use('dodge'),start=333,length=11,blend=2)]
    def face(frame,mouth,blink=0):
        return dict(frame=frame,sourceShapes=[dict(name='JawOpen',weight=mouth),dict(name='EyeBlink',weight=blink)])
    a['face']=[face(f,m,e) for f,m,e in [(0,0,0),(83,.12,0),(106,.035,0),(127,.08,0),(132,.26,.10),
        (144,.07,0),(211,0,0),(222,.18,.22),(231,.22,0),(259,.035,0),(338,.24,0),(368,.04,0),(511,.09,0),(590,.03,0)]]
    b['face']=[face(f,m,e) for f,m,e in [(0,.015,0),(108,.03,0),(144,.02,0),(149,.24,.72),(153,.33,.08),
        (174,.13,0),(202,.04,0),(220,.18,.09),(246,.08,0),(334,.03,0),(342,.25,.25),(370,.08,0),(473,.25,0),(525,.06,0)]]
    d['combatCues'][3].update(strength=1.18,effects=dict(trail=True,impact=True,radius=.048,lifetime=.58,particles=70))
    film=folder/'潮台.director';qa['write'](film,d)
    with tempfile.TemporaryDirectory(prefix='DirectorCombatStage-') as tmp:
        player=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(tmp),
            Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('CombatStageProbe.cs'))
        # 私有副本用当前源码验证，片库新增的随包授权也从同一次源码复制。
        shutil.copytree(root/'Assets/StreamingAssets/Licenses',player.parent/'DirectorStudio_Data/StreamingAssets/Licenses',
                        dirs_exist_ok=True,ignore=shutil.ignore_patterns('*.meta'))
        qa['command'](player,[film],folder/'复演.log',dict(os.environ,DIRECTOR_COMBAT_STAGE=str(folder)))
        if args.render:
            qa['command'](player,['--render',film,folder/'潮台-连续表演.mp4','--width','960','--height','540'],folder/'连续表演.log')
            events=json.loads((folder/'事件.json').read_text('utf-8-sig'))['events']
            for item,offset in [({'cue':'上阶','frame':80},0),(events[1],0),(events[3],4)]:
                title=item['cue']+'-路径追踪'
                qa['command'](player,['--trace-still',film,folder/(title+'.png'),'--frame',str(item['frame']+offset),
                    '--width','960','--height','540','--samples','32','--bounces','4'],folder/(title+'.log'))
    print(folder)
if __name__=='__main__':main()
