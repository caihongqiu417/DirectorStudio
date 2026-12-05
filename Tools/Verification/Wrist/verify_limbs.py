"""两位素材库演员和一位自定义映射 GLB 的双腕、双踝目标、撤销和保存复开。"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'Tools/Verification/PoseTiming'))
from verify import private_player,command


def main():
    stock,source,out=map(lambda p:Path(p).resolve(),sys.argv[1:4]);out.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='DirectorLimbs-') as temp:
        work=Path(temp);exe=private_player(stock,work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('LimbProbe.cs'))
        glb=source.read_bytes();h=hashlib.sha256(glb).hexdigest();model='castglb:'+h
        models=work/'Models';models.mkdir();shutil.copyfile(source,models/(h+'.glb'))
        g=json.loads(glb[20:20+int.from_bytes(glb[12:16],'little')]);nodes=g['nodes'];parents={c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
        def path(i):return (path(parents[i])+'/' if i in parents else '')+nodes[i]['name']
        paths={n['name']:path(i) for i,n in enumerate(nodes)}
        roles={'Pelvis':'Skeleton_torso_joint_1'}
        for side in ['Left','Right']:
            s=side[0]
            for i,role in enumerate(('Thigh','Shin','Foot')):roles[side+role]=f'leg_joint_{s}_{i+1}'
            arms=(['Skeleton_arm_joint_R','Skeleton_arm_joint_R__2_','Skeleton_arm_joint_R__3_'] if s=='R'
                  else ['Skeleton_arm_joint_L__4_','Skeleton_arm_joint_L__3_','Skeleton_arm_joint_L__2_'])
            for role,node in zip(('UpperArm','Forearm','Hand'),arms):roles[side+role]=node
        settings=dict(asset=model,name='CesiumMan',sourceName=source.name,scale=1,idle=g['animations'][0].get('name','Animation 0'),
                      joints=[dict(semantic=k,source=paths[n]) for k,n in roles.items()])
        actors=[dict(id=id,name=id,asset=asset,position=dict(x=(i-1)*1.6,y=0,z=0),actions=[],poses=[],face=[],path=[])
                for i,(id,asset) in enumerate([('knight','Knight'),('sakurada','Sakurada'),('cesium',model)])]
        doc=dict(version=1,title='四肢 IK 回归',duration=36,fps=24,actors=actors,importedCast=[settings],stage=dict(set='Studio',hour=14),shots=[])
        fixture=work/'limbs.director';fixture.write_text(json.dumps(doc,ensure_ascii=False),'utf-8')
        command(exe,[fixture],out/'player.log',dict(os.environ,LIMB_REPORT=str(out/'limbs.json')))
        report=json.loads((out/'limbs.json').read_text('utf-8-sig'))['parts'];print('limbs',len(report),'maxTargetMm',max(x['targetMm'] for x in report))


if __name__=='__main__':main()
