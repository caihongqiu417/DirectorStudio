"""生成一个双指示板样件，两个独立骨骼各有一个来自制作端的单帧动作。"""
import sys
from pathlib import Path

import bpy
from mathutils import Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
data=bpy.data.armatures.new("Hinge joints")
rig=bpy.data.objects.new("Sign mechanism",data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
for name,height in [("upper",.7),("lower",.25)]:
    bone=data.edit_bones.new(name)
    bone.head=(0,0,height)
    bone.tail=(0,0,height+.15)
bpy.ops.object.mode_set(mode="OBJECT")

# 两片独立的盒形板，共用一份有平移、旋转的对象局部空间。
vertices=[]
faces=[]
for center in [.7,.25]:
    offset=len(vertices)
    vertices.extend([(x,y,center+z) for z in [-.07,.07] for y in [-.035,.035] for x in [-.32,.32]])
    faces.extend([tuple(i+offset for i in face) for face in
                  [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]])
mesh=bpy.data.meshes.new("Two plates")
mesh.from_pydata(vertices,[],faces);mesh.update()
sign=bpy.data.objects.new("Signal plates",mesh);scene.collection.objects.link(sign)
sign.matrix_world=Matrix.Translation((.04,-.09,.18))@Matrix.Rotation(.16,4,'Z')
rig.matrix_world=sign.matrix_world.copy()
material=bpy.data.materials.new("Paint");mesh.materials.append(material)
for index,name in enumerate(["upper","lower"]):
    group=sign.vertex_groups.new(name=name)
    group.add(list(range(index*8,index*8+8)),1.0,'REPLACE')
mod=sign.modifiers.new("Hinges",'ARMATURE');mod.object=rig

# 参考帧使用中立姿势。两个外部作者动作在各自的骨骼局部空间平移板件。
anim=rig.animation_data_create()
for pose,bone_name,move in [("Slide upper","upper",(.18,.09,0)),("Slide lower","lower",(-.21,-.04,0))]:
    action=bpy.data.actions.new(pose);action.use_fake_user=True;anim.action=action
    bone=rig.pose.bones[bone_name];bone.location=move
    bone.keyframe_insert(data_path="location",frame=1)
    anim.action=None;bone.location=(0,0,0)
scene.frame_set(1)
out=Path(sys.argv[sys.argv.index("--")+1]).resolve();out.parent.mkdir(exist_ok=True,parents=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out))
