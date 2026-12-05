"""从相同进入/离开姿势求取攻防接缝。before 和 after 使用对应版本的运行时。"""
import argparse
import copy
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
from zipfile import ZipFile

root=Path(__file__).resolve().parents[3]
qa=runpy.run_path(str(root/'Tools/Verification/PoseTiming/verify.py'))
out=root/'Evidence/CombatBlend'
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('label')
    parser.add_argument('--baseline-revision',help='仅在临时 Player 中重编指定 Git 版本的动作模块')
    args=parser.parse_args();folder=out/args.label;folder.mkdir(parents=True,exist_ok=True)
    with ZipFile(root/'Evidence/CombatStage/踏面版/潮台.directorpack') as pack:pack.extractall(out)
    film=json.loads((out/'project.director').read_text('utf-8-sig'))
    a,b=film['actors'];near=film['combatCues'][1];spell=film['combatCues'][0]
    for actor,x,yaw in [(a,2.9,90),(b,3.5,-90)]:
        actor.update(path=[],position={'x':x,'y':.44,'z':11.7},yaw=yaw,terrainFollow=False,actions=[],gaze=[],face=[],motionMatching=False)
    b['position']['z']-=.10
    def motion(name):return next(m['asset'] for m in film['importedMotions'] if m['name']==name)
    def take(start,end):
        return dict(enabled=True,shoulderDelay=3,sourceIn=start,sourceOut=end,timing=[])
    def event(model,name,giver,receiver,frames,clip,reaction,ends):
        e=copy.deepcopy(model);e.update(id=name,attacker=giver['id'],defender=receiver['id'],sourceClip=motion(clip),reactionClip=motion(reaction),
            attackTiming=take(*ends),reactionTiming=take(.1,.53),effects=dict(trail=False,impact=False,charge=False),
            start=frames[0],launch=frames[1],impact=frames[2],recover=frames[3])
        return e
    film['combatCues']=[
        event(near,'近身',b,a,[5,16,31,47],'反击 · 回身挥动','格挡后受力',(.12,.59)),
        event(near,'反击',a,b,[48,57,71,80],'施放 · 发射','受击 · 收肩',(.12,.62)),
        event(near,'再接',b,a,[81,93,111,120],'反击 · 回身挥动','格挡后受力',(.76,1.26))]
    # 导演在出手中段加一层缓入的上身动作。两次运行只更换程序版本。
    b['actions']=[dict(clip=motion('格挡'),upperBody=True,start=24,length=8,blend=6,speed=.65)]
    film.update(duration=126,shots=[dict(id='fixed',name='全身固定',start=0,keys=[dict(frame=0,
        position=dict(x=3.2,y=1.65,z=16.8),aim=dict(x=3.2,y=1.52,z=11.70),focal=40,focus=5.1,aperture=8)])])
    doc=out/'连续攻防.director';qa['write'](doc,film)
    with tempfile.TemporaryDirectory(prefix='DirectorCombatBlend-') as tmp:
        player=qa['private_player'](root/'Build/Windows/DirectorStudio.exe',Path(tmp),Path('D:/ProgramFiles/Unity6.2/Editor/Data'),
            Path(__file__).with_name('CombatBlendProbe.cs'))
        if args.baseline_revision:
            # 复查上一版，只替换本功能所改的动作模块；共享工作区与已安装客户端都不切换。
            work=Path(tmp);response=work/'timing.rsp';settings=response.read_text('utf-8')
            sources=['ActionRegions','ActorMotionRetarget','CombatPerformance','StagePlayback.Combat','StagePlayback.Retarget','StagePlayback']
            for name in sources:
                source='Assets/Runtime/'+name+'.cs';old=work/(name+'.cs')
                old.write_bytes(subprocess.check_output(['git','show',args.baseline_revision+':'+source],cwd=root))
                settings=settings.replace('"'+source+'"','"'+old.as_posix()+'"')
            response.write_text(settings,'utf-8')
            unity=Path('D:/ProgramFiles/Unity6.2/Editor/Data')
            subprocess.run([unity/'NetCoreRuntime/dotnet.exe',unity/'DotNetSdkRoslyn/csc.dll','@'+str(response)],cwd=root,check=True)
        qa['command'](player,[doc],folder/'player.log',dict(os.environ,DIRECTOR_BLEND_REVIEW=str(folder),DIRECTOR_BLEND_MOVED='0' if args.baseline_revision else '1'))
if __name__=='__main__':main()
