"""Blender 5.0.1 converts the licensed Knight FBX's evaluated performance skeleton to Y-up BVH."""
from pathlib import Path
import hashlib
import json
import math
import uuid
import bpy
from mathutils import Matrix

root = Path(__file__).resolve().parents[3]
folder = root / "Assets/StreamingAssets/Examples/Motions"
source = root / "Assets/Resources/Cast/Knight/Knight.fbx"
assert hashlib.sha256(source.read_bytes()).hexdigest() == "b25e35cc7eaaa3c7c103f10a4f41fde1cbd81936fede9aa9ae4efbd29d40ba1b"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=str(source))
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
scene = bpy.context.scene
adapter = Matrix.Rotation(-math.pi/2, 4, "X")
tree = [("Pelvis","hips",None),("Spine","spine","Pelvis"),("Chest","chest","Spine"),("Head","head","Chest")]
for side, suffix in (("Left",".l"),("Right",".r")):
    tree.extend([(side+"UpperArm","upperarm"+suffix,"Chest"),(side+"Forearm","lowerarm"+suffix,side+"UpperArm"),
                 (side+"Hand","hand"+suffix,side+"Forearm"),(side+"Thigh","upperleg"+suffix,"Pelvis"),
                 (side+"Shin","lowerleg"+suffix,side+"Thigh"),(side+"Foot","foot"+suffix,side+"Shin")])
rest = {n:adapter @ arm.matrix_world @ arm.data.bones[b].matrix_local for n,b,parent in tree}
bindings = {}
order = []
lines = ["HIERARCHY"]
def vector(value):
    return " ".join(f"{x:.6f}" for x in value)
def hierarchy(role, depth, path):
    n,b,parent=next(e for e in tree if e[0]==role)
    order.append((n,b,parent));path=(path+"/" if path else "")+n;bindings[n]=path
    tab="  "*depth
    offset=rest[n].translation.copy()
    if parent:offset-=rest[parent].translation
    lines.extend([tab+("JOINT " if parent else "ROOT ")+n,tab+"{",tab+"  OFFSET "+vector(offset)])
    # Blender XYZ Euler uses Rz * Ry * Rx; channel order in the BVH carries this multiplication order.
    lines.append(tab+"  CHANNELS "+("3 " if parent else "6 Xposition Yposition Zposition ")+"Zrotation Yrotation Xrotation")
    children=[e[0] for e in tree if e[2]==role]
    for child in children:hierarchy(child,depth+1,path)
    if not children:
        tail=adapter @ arm.matrix_world @ arm.data.bones[b].tail_local
        lines.extend([tab+"  End Site",tab+"  {",tab+"    OFFSET "+vector(tail-rest[n].translation),tab+"  }"])
    lines.append(tab+"}")
hierarchy("Pelvis",0,"")
header=list(lines)
entries=[]
moves=[
    ("strike","挥击","1H_Melee_Attack_Slice_Horizontal"),("cast","施放 · 发射","Spellcast_Shoot"),
    ("block","格挡","Block"),("blockHit","格挡后受力","Block_Hit"),("dodge","侧闪","Dodge_Left"),
    ("hit","受击 · 收肩","Hit_A"),("hitHeavy","受击 · 大幅后仰","Hit_B"),
    ("counter","反击 · 回身挥动","2H_Melee_Attack_Spin"),("chant","施放 · 蓄力","Spellcast_Long")]
for role,label,clip in moves:
    action=bpy.data.actions["Rig|"+clip]
    arm.animation_data.action=action
    arm.animation_data.action_slot=action.slots[0]
    start,end=map(int,action.frame_range)
    frames=[]
    for f in range(start,end+1):
        scene.frame_set(f)
        q={}
        values=[]
        for n,b,parent in order:
            posed=adapter @ arm.matrix_world @ arm.pose.bones[b].matrix
            q[n]=posed.to_quaternion() @ rest[n].to_quaternion().inverted()
            rotation=q[parent].inverted() @ q[n] if parent else q[n]
            if not parent: values.extend(posed.translation-rest[n].translation)
            values.extend(math.degrees(v) for v in reversed(rotation.to_euler("XYZ")))
        frames.append(vector(values))
    data=("\n".join(header+["MOTION",f"Frames: {len(frames)}",f"Frame Time: {scene.render.fps_base/scene.render.fps:.9f}"]+frames)+"\n").encode()
    assert len(set(frames))>2,clip
    key=hashlib.sha256(data).hexdigest()
    file=folder/(key+".bvh");file.write_bytes(data)
    meta=file.with_suffix(".bvh.meta")
    if not meta.exists():meta.write_text("fileFormatVersion: 2\nguid: "+uuid.uuid4().hex+"\n",encoding="utf8")
    credit=("Kay Lousberg, KayKit Adventurers 1.0 (CC0 1.0). "+clip+". "
            "https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47 . "
            "Evaluated at the original FBX cadence, Y-up BVH with 16 deform joints; converted for Director Studio.")
    entries.append(dict(role=role,motion=dict(asset="bvh:"+key,name=label,credit=credit,
                        joints=[dict(semantic=n,source=bindings[n]) for n,_,_ in order])))
    if role in ("block","dodge"):
        entries[-1]["defenseFromStart"]=True
    print("DIRECTOR_COMBAT_MOTION",role,len(frames),key)
(folder/"combat.json").write_text(json.dumps(dict(moves=entries),ensure_ascii=False,indent=2)+"\n",encoding="utf8")
