"""Blender 5.0+ 后台只读。记录作者文件实际携带的数据块、绑定动作与 NLA 片段。"""
import bpy
import hashlib
import json
from pathlib import Path
import sys

source=Path(bpy.data.filepath)
rig=bpy.data.objects["RIG-Ellie"]

def curves(a):
    for layer in a.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves

actions=[]
for action in bpy.data.actions:
    tracks=list(curves(action)); sample=[]
    for fc in tracks:
        points=[p.co.y for p in fc.keyframe_points]
        if len(points)>1 and max(points)-min(points)>.00001:sample.append(fc.data_path)
    actions.append(dict(name=action.name,range=list(action.frame_range),tracks=len(tracks),animatedCurves=len(sample),
                        animatedPathExamples=sample[:5],poseAsset=action.asset_data is not None))
animation=rig.animation_data
driven={}
for bone in rig.pose.bones:
    for constraint in bone.constraints:
        if constraint.type=="ACTION" and constraint.action:
            driven.setdefault(constraint.action.name,[]).append(dict(bone=bone.name,constraint=constraint.name))
report=dict(source=source.name,sha256=hashlib.sha256(source.read_bytes()).hexdigest(),blender=bpy.app.version_string,
            scenes=[s.name for s in bpy.data.scenes],objectCount=len(bpy.data.objects),boneCount=len(rig.data.bones),
            rigActiveAction=animation.action.name if animation and animation.action else None,
            rigNla=[(track.name,[(s.name,s.action.name if s.action else None) for s in track.strips]) for track in animation.nla_tracks] if animation else [],
            actionConstraintUses={k:dict(count=len(v),examples=v[:3]) for k,v in driven.items()},actions=actions)
Path(sys.argv[sys.argv.index("--")+1]).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf8")
