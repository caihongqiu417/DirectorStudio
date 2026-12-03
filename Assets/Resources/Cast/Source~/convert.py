"""Blender 5.0.1. Bake five authored cycles on the original VRM skeleton, preserving mesh blend shapes."""
import bpy,sys,pathlib,json,math
from mathutils import Vector,Quaternion

root=pathlib.Path(__file__).parent
name=sys.argv[-1]
out=root/name
slots=json.loads((out/'bones.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/(name+'.standard.glb')))
rig=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
scene=bpy.context.scene
scene.render.fps=24;scene.frame_start=0;scene.frame_end=265 if name in ('HarborPilot','HarborScholar') else 192
rig.animation_data_clear()
for obj in bpy.context.scene.objects:
    if obj.type=='MESH' and obj.data.shape_keys:
        print('SHAPE_MESH',obj.name,[x.name for x in obj.data.shape_keys.key_blocks][:13])
    if obj.type=='MESH':
        print('SURFACES',obj.name,[s.name for s in obj.material_slots][:4])

def world_delta(pb,rotation):
    rest=(rig.matrix_world @ pb.bone.matrix_local).to_quaternion()
    return rest.inverted()@rotation@rest
def global_to_direction(pb,child,dest):
    direction=rig.matrix_world.to_3x3() @ (child.bone.head_local-pb.bone.head_local)
    return direction.normalized().rotation_difference(Vector(dest).normalized())
def angle(axis,degree):return Quaternion(Vector(axis),math.radians(degree))
X,Y,Z=(1,0,0),(0,1,0),(0,0,1)
for frame in range(scene.frame_end+1):
    if frame<49: action,p='idle',frame/48
    elif frame<74: action,p='walk',(frame-49)/24
    elif frame<95: action,p='run',(frame-74)/20
    elif frame<144: action,p='interact',(frame-95)/48
    elif frame<193: action,p='cheer',(frame-144)/48
    elif frame<218: action,p='left',(frame-193)/24
    elif frame<243: action,p='right',(frame-218)/24
    else: action,p='stop',(frame-243)/22
    phase=2*math.pi*p; wave=math.sin(phase); lift=math.sin(math.pi*p)**2
    values={}
    for side,factor in [('left',1),('right',-1)]:
        arm=rig.pose.bones[slots[side+'UpperArm']]
        fore=rig.pose.bones[slots[side+'LowerArm']]
        # Bone names describe actor sides. The rest-pose sign supplies the actual world X sign.
        dv=rig.matrix_world.to_3x3() @ (fore.bone.head_local-arm.bone.head_local)
        lr=1 if dv.x>0 else -1
        reach=lift if action=='interact' and side=='right' else 0
        cheering=lift if action=='cheer' else 0
        turn=-1 if action=='left' else 1 if action=='right' else 0
        step=(1-p)**1.5 if action=='stop' else 1
        locomotion=action in ('walk','left','right','stop')
        swing=wave*factor*step*(.20 if locomotion else .38 if action=='run' else .018)
        dest=(lr*(.13+.48*cheering),-.055+swing-.95*reach,-.95+1.80*cheering+.62*reach)
        values[side+'UpperArm']=global_to_direction(arm,fore,dest)
        values[side+'LowerArm']=angle(X,(-16 if action=='run' else -8)-12*reach)
        steps=(32 if action=='run' else (21+5*turn*factor) if locomotion else 0)*step
        values[side+'UpperLeg']=angle(Z,turn*(6+9*wave*factor))@angle(Y,turn*(4+3*wave*factor))@angle(X,wave*factor*steps)
        values[side+'LowerLeg']=angle(X,-max(0,wave*factor)*(45 if action=='run' else 28 if locomotion else 0)*step)
        values[side+'Foot']=angle(X,max(0,wave*factor)*steps*.45)
    values['spine']=angle(Y,(1.4 if action in ('walk','run') else .6)*wave)@angle(X,(-4 if action=='run' else 0)-3*lift*(action=='interact'))
    if turn:values['spine']=angle(Y,turn*(7+2*wave))@angle(Z,turn*8)@values['spine']
    if action=='stop':values['spine']=angle(X,5*math.sin(math.pi*p))@values['spine']
    values['head']=angle(Z,3*wave if action=='idle' else 1.8*wave)
    for key,quat in values.items():
        pb=rig.pose.bones[slots[key]];pb.rotation_mode='QUATERNION'
        rot=world_delta(pb,quat)
        # Keep quaternion key interpolation on the shortest arc.
        if pb.rotation_quaternion.dot(rot)<0:rot.negate()
        pb.rotation_quaternion=rot;pb.keyframe_insert('rotation_quaternion',frame=frame)
scene.frame_set(0)
bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    if obj.type in ('ARMATURE','EMPTY') or (obj.type=='MESH' and obj.find_armature()==rig):obj.select_set(True)
bpy.context.view_layer.objects.active=rig
bpy.ops.export_scene.fbx(filepath=str(out/(name+'.fbx')),use_selection=True,add_leaf_bones=False,
    use_mesh_modifiers=False,apply_scale_options='FBX_SCALE_UNITS',bake_anim=True,bake_anim_use_nla_strips=False,bake_anim_use_all_actions=False,
    bake_anim_simplify_factor=0, path_mode='STRIP',object_types={'MESH','ARMATURE','EMPTY'},
    axis_forward='-Z',axis_up='Y')
print('ACTOR_EXPORT_OK',name)
