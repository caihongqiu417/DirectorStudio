"""Measure two captures and prepare their joint directions for BakeGaits.cs in Unity."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np


# The Bruce Hahne converter stamped every BVH at 120 Hz. CMU lists subject 74 at 60 Hz.
# Frame numbers are zero-based and inclusive. Both ends fall inside left-foot support.
TAKES = [
    ('74_19', 60, 172, 257, 'RampUp', '上坡步行'),
    ('114_09', 120, 582, 780, 'StairsUp', '上台阶'),
    ('114_09', 120, 781, 954, 'StairsDown', '下台阶')]
METERS = .0254 / .45  # CMU's published ASF/AMC length conversion.
SOURCE_SHA256 = {'74_19':'39d9e18a5934645c0c9695e6d9e53e3c92a937f9dca98904213c6dff05b8f91a',
                 '114_09':'2c34fdc358c7de251e160c04fb49003f6705061d9e32125b534ee6ce0af21258'}


def unit(value):
    return value / np.linalg.norm(value, axis=-1, keepdims=True)


def xyz(arr):
    return [{'x':float(x),'y':float(y),'z':float(z)} for x,y,z in arr]


def axes(right, front):
    up = np.array([0.,1.,0.]); front = unit(front * [1,0,1])
    transverse = unit(np.cross(up,front))
    if transverse @ right < 0: transverse = -transverse
    return np.array([transverse,up,front])


def prepare(source, fps, start, end, stem, label, bvh):
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    if digest!=SOURCE_SHA256[source.stem]:raise ValueError('This frame selection requires the original '+source.name)
    clip=bvh.read(source); rot,points=bvh.forward(clip); points*=METERS
    # The two BVH conversions use different names for the same CMU joint hierarchy.
    aliases=[('Hips','root'),('Spine','lowerback'),('Spine1','upperback'),('Neck','lowerneck'),('Head','head')]
    names=['pelvis','spine','ribs','neck','head']
    for side,word in [('l','Left'),('r','Right')]:
        for short,en,cmu in [('thigh','UpLeg','femur'),('shin','Leg','tibia'),('ankle','Foot','foot'),('toe','ToeBase','toes'),('collar','Shoulder','clavicle'),('arm','Arm','humerus'),('forearm','ForeArm','radius'),('hand','Hand','hand')]:
            names.append(side+short);aliases.append((word+en,side+cmu))
    idx={key:clip.find(*a) for key,a in zip(names,aliases)}
    assert all(i>=0 for i in idx.values())
    rest=np.zeros((len(clip.names),3))
    for i,parent in enumerate(clip.parents):rest[i]=(rest[parent] if parent>=0 else 0)+clip.offsets[i]*METERS
    l,r=idx['lthigh'],idx['rthigh'];la,lt,ra,rt=(idx[k] for k in ['lankle','ltoe','rankle','rtoe'])
    sole=(points[:,la]+points[:,lt])/2
    delta=sole[end]-sole[start];heading=axes(np.mean(points[start:end,r]-points[start:end,l],axis=0),delta)
    bind=axes(rest[r]-rest[l],rest[lt]-rest[la]+rest[rt]-rest[ra]);duration=(end-start)/fps
    lift=delta[1];travel=np.linalg.norm(delta[[0,2]]);slope=float(np.degrees(np.arctan2(lift,travel)))
    speed=np.linalg.norm(delta)/duration;left_speed=np.linalg.norm(np.gradient(sole,axis=0)*fps,axis=1)
    # First sustained left support after the right-foot step. Foot-centre speed in m/s.
    contact=next(i for i in range(start+(end-start)//3,end) if np.max(left_speed[i:i+max(2,round(.06*fps))]) < .22)
    phase=(contact-start)/(end-start)
    times=np.unique(np.append(np.arange(start,end,max(1,round(fps/30))),end));n=(times-start)/(end-start)
    # These exports have different zero-length spine helper joints. The head and rib cage are shared anatomical landmarks.
    spec=[('Thighs_Center','Spine','pelvis','ribs'),('Spine','RibCage','spine','ribs'),('RibCage','Chest','ribs','head'),('Chest','Neck','ribs','head'),('Neck','Head','neck','head'),('Head','','head','')]
    for x,X in [('l','L'),('r','R')]:
        for target,child,j,c in [('Thigh','Knee','thigh','shin'),('Knee','Foot','shin','ankle'),('Foot','Toes','ankle','toe'),('Toes','','toe',''),('Shoulder','UpperArm','collar','arm'),('UpperArm','Forearm','arm','forearm'),('Forearm','Wrist','forearm','hand'),('Wrist','','hand','')]:
            spec.append((target+'.'+X,child+'.'+X if child else '',x+j,x+c if c else ''))
    joints=[]
    for target,child,k,c in spec:
        i=idx[k];world=rot[times,i];orient=heading @ world @ bind.T
        if child:
            direction=unit((points[times,idx[c]]-points[times,i]) @ heading.T)
            bindAim=unit(bind @ (rest[idx[c]]-rest[i]))
        else:
            bindAim=np.array([0.,0.,1.]);direction=orient @ bindAim
        # Bind-pose up for each anatomical axis; the measured source rotation preserves axial roll.
        up=np.array([0.,1.,0.]) if abs(bindAim[1]) < .8 else np.array([0.,0.,1.]);roll=orient @ up
        joints.append({'name':'DEF-'+target,'child':'DEF-'+child if child else '', 'restUp':xyz([up])[0],
                       'aim':xyz(direction),'roll':xyz(roll)})
    pelvis=points[times,idx['pelvis']];line=(1-n[:,None])*pelvis[0]+n[:,None]*pelvis[-1];shift=(pelvis-line) @ heading.T
    # Subtract the plane determined by the two measured left toe support positions. The SDK supplies stage translation.
    surface=points[start,lt,1]+((pelvis-points[start,lt]) @ heading[2])*(lift/travel)
    minToe=np.minimum(points[times,lt,1],points[times,rt,1]);leg=(np.linalg.norm(rest[idx['lshin']]-rest[l])+np.linalg.norm(rest[la]-rest[idx['lshin']]))
    shift[:,1]=minToe-surface
    clipId=f'cmu-{source.stem.replace("_","-")}-{start}-{end}-v1'
    meta=dict(id=clipId,stem=stem,label=label,source=source.name,sha256=digest,fps=fps,start=start,end=end,contactFrame=contact,leftPlantPhase=phase,metersPerSourceUnit=METERS,stanceRunMeters=travel,stanceRiseMeters=lift,slopeDegrees=slope,speedMetersPerSecond=float(speed),duration=duration,legLength=float(leg))
    return dict(**meta,time=((times-start)/fps).tolist(),joints=joints,root=xyz(shift)),meta


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--bvh-tools',required=True,type=Path);p.add_argument('--source',required=True,type=Path);p.add_argument('--out',required=True,type=Path);a=p.parse_args()
    sys.path.insert(0,str(a.bvh_tools.resolve()));import bvhio
    a.out.mkdir(parents=True,exist_ok=True);takes=[];rows=[]
    for name,fps,start,end,stem,label in TAKES:
        data,row=prepare(a.source/(name+'.bvh'),fps,start,end,stem,label,bvhio);takes.append(data);rows.append(row)
    (a.out/'directions.json').write_text(json.dumps({'takes':takes},ensure_ascii=False,allow_nan=False),'utf8')
    (a.out/'source-measures.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),'utf8')
