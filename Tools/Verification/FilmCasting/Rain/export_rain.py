"""Bake Rain v2's authored meshes and facial controls onto an editable FK skeleton.

blender -b -Y rain_rig.blend --python-exit-code 1 -P export_rain.py -- textures Rain.glb
"""
import hashlib
import json
import math
import re
import struct
import sys
from collections import defaultdict
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

textures, target = [Path(x).resolve() for x in sys.argv[sys.argv.index('--') + 1:]]
source = bpy.data.objects['RIG-rain']
credit = 'Rain Rig © Blender Foundation | cloud.blender.org'
url = 'https://studio.blender.org/characters/rain/v2/'
license_url = 'https://creativecommons.org/licenses/by/4.0/'
changes = 'Adapted from Rain v2. Evaluated subdivision, runtime body and finger skin, four facial controls baked to morph targets, PBR material conversion and a relaxed standing take.'
roles = {}
landmarks = {}


def landmark(name, original, parent=None):
    landmarks[name] = (original, parent)
    roles[original] = name


landmark('Pelvis', 'DEF-Pelvis')
landmark('Spine', 'DEF-Spine1', 'Pelvis')
landmark('Ribcage', 'DEF-Spine2', 'Spine')
landmark('Chest', 'DEF-Spine3', 'Ribcage')
landmark('Neck', 'DEF-Neck', 'Chest')
landmark('Head', 'DEF-Head', 'Neck')
for side, suffix in [('Left', '.L'), ('Right', '.R')]:
    for name, original, parent in (
        ('Shoulder', 'Clavicle', 'Chest'), ('UpperArm', 'Upperarm1', side+'Shoulder'),
        ('Forearm', 'Forearm1', side+'UpperArm'), ('Hand', 'Hand', side+'Forearm'),
        ('Thigh', 'Thigh1', 'Pelvis'), ('Shin', 'Shin1', side+'Thigh'),
        ('Foot', 'Foot', side+'Shin'), ('Toe', 'Toe', side+'Foot'), ('Eye', 'Eye', 'Head')):
        landmark(side+name, 'DEF-'+original+suffix, parent)
    for digit in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
        parent = side+'Hand'
        for segment in range(1, 4 if digit == 'Thumb' else 5):
            # The original index/middle/ring/pinky include metacarpals before the knuckle.
            part = str(segment) if digit == 'Thumb' else ('Metacarpal' if segment == 1 else str(segment-1))
            name = side+('Little' if digit == 'Pinky' else digit)+part
            landmark(name, 'DEF-'+digit+str(segment)+suffix, parent)
            parent = name
    for src, dst in [('Forearm2','Forearm'), ('Upperarm2','UpperArm'), ('Thigh2','Thigh'), ('Shin2','Shin')]:
        roles['DEF-'+src+suffix] = side+dst
for chain, parent, count in [('Scarf', 'Chest', 3), ('Hair_Ponytail', 'Head', 4), ('Hair_Strand', 'Head', 2)]:
    for segment in range(1, count+1):
        name = chain+str(segment)
        landmark(name, 'DEF-'+name, parent)
        parent = name

src_bones = source.data.bones
for original in src_bones:
    name = original.name
    if name in roles or not (name.startswith('DEF-') or name.startswith('Hair_Ponytail')): continue
    side = 'Left' if '.L' in name else 'Right'
    if name.startswith('DEF-COR-'):
        helper = name[8:].lower()
        for tag, dst in [('thumb','Thumb2'), ('upperarm','UpperArm'), ('clavicle','Shoulder'), ('shin','Shin'), ('thigh','Thigh'), ('hip','Thigh'), ('ankle','Foot')]:
            if tag in helper:
                roles[name] = side+dst
                break
    elif name.startswith('Hair_Ponytail'):
        roles[name] = 'Hair_Ponytail1'
    else:
        # Facial landmark motion is baked into target shapes. Their neutral skin follows the head.
        roles[name] = 'Head'

parts = [ob for ob in bpy.context.scene.objects if ob.name.startswith('GEO-rain_') and ob.visible_get()
         and not ob.hide_render and ob.name != 'GEO-rain_eye_cornea']
# The source cornea uses ray-refraction. An opaque duplicate surface would cover the painted eyes.
for ob in parts:
    for mod in ob.modifiers:
        if mod.type == 'SUBSURF':
            mod.show_viewport = True
            mod.levels = 1
bpy.context.view_layer.update()
face_parts = [ob for ob in parts if ob.name.split('_', 1)[1] in ('head','eyebrows','eyelashes','gums_upper','gums_lower','tongue')]
graph = bpy.context.evaluated_depsgraph_get()


def points(ob):
    mesh = ob.evaluated_get(graph).data
    co = np.empty(len(mesh.vertices)*3, dtype=np.float32)
    mesh.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


neutral = {ob.name: points(ob) for ob in face_parts}
face_shapes = {ob.name: {} for ob in face_parts}
for shape in ('EyeBlink', 'BrowRaise', 'MouthSmile', 'JawOpen'):
    changed = []
    def move(name, attr, value):
        bone = source.pose.bones[name]
        changed.append((bone, attr, getattr(bone, attr).copy()))
        setattr(bone, attr, value)
    for side in ('.L', '.R'):
        if shape == 'EyeBlink':
            move('ACT-Eyelid_Upper'+side, 'location', (0,-.04,0))
        elif shape == 'BrowRaise':
            move('MSTR-Eyebrow'+side, 'location', (0,.015,0))
        elif shape == 'MouthSmile':
            move('ACT-Lips_Corner'+side, 'location', (0,.022,.015))
    if shape == 'JawOpen': move('MSTR-Jaw', 'rotation_euler', (math.radians(15),0,0))
    bpy.context.view_layer.update()
    for ob in face_parts:
        co = points(ob)
        moved = np.linalg.norm(co-neutral[ob.name], axis=1)
        if moved.max() > .0001:
            face_shapes[ob.name][shape] = co
            print('MORPH', ob.name, shape, len(co), round(float(moved.max())*1000,2))
    for bone, attr, value in changed: setattr(bone, attr, value)
    bpy.context.view_layer.update()
assert all(any(name in shapes for shapes in face_shapes.values()) for name in ('EyeBlink','BrowRaise','MouthSmile','JawOpen'))

# Keep the source bind locations. Give the upper and lower limbs continuous, parented FK chains.
armature = bpy.data.armatures.new('Rain body')
rig = bpy.data.objects.new('RainRig', armature)
bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name, (original, parent) in landmarks.items():
    bone = armature.edit_bones.new(name)
    old = src_bones[original]
    bone.head, bone.tail = old.head_local, old.tail_local
    bone.align_roll(old.matrix_local.to_3x3().col[2])
    if parent: bone.parent = armature.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')

materials = {}
def material(name, tex=None, rgb=(1,1,1), rough=.52, color_attribute=None):
    if name in materials: return materials[name]
    result = bpy.data.materials.new(name)
    result.use_nodes = True
    tree = result.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*rgb,1)
    bsdf.inputs['Roughness'].default_value = rough
    if tex:
        image = tree.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(textures/(tex+'.jpg')), check_existing=True)
        tree.links.new(image.outputs['Color'], bsdf.inputs['Base Color'])
    elif color_attribute:
        color = tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name = color_attribute
        tree.links.new(color.outputs['Color'], bsdf.inputs['Base Color'])
    materials[name] = result
    return result


def bindings(name, mesh):
    if name == 'head': return [material('Rain face','head')]
    if name == 'body': return [material('Rain skin','body'), material('Rain hands','hands')]
    surface = []
    for slot in mesh.materials:
        role = slot.name.split('.')[-1]
        if role in ('eyes', 'jeans','hair','shoes'):
            surface.append(material('Rain '+role,role,rough=.26 if role=='eyes' else .55))
        elif role in ('eyebrows','eyelashes','gums','teeth','scarf','tongue','hairband'):
            channel = 'Rain' if mesh.color_attributes.get('Rain') else 'Col'
            surface.append(material('Rain '+role,color_attribute=channel))
        else:
            tint = {'top':(.66,.66,.66),'laces':(.41,.41,.41),'metal':(.4,.4,.4),'socks':(.72,.72,.72)}
            surface.append(material('Rain '+role,rgb=tint[role]))
    return surface


export = [rig]
for ob in parts:
    ev = ob.evaluated_get(graph)
    mesh = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=graph)
    name = ob.name.split('_',1)[1]
    new = bpy.data.objects.new('Rain '+name, mesh)
    bpy.context.scene.collection.objects.link(new)
    new.parent = rig
    new.matrix_world = ev.matrix_world.copy()
    assigned = [p.material_index for p in mesh.polygons]
    mats = bindings(name, mesh)
    uv = mesh.uv_layers.active.data
    if name in ('head','body'):
        for poly in mesh.polygons:
            # Rain's source body maps use UDIM 1001 for body, 1002 for hands, 1003 for face.
            tile = math.floor(sum(uv[i].uv.x for i in poly.loop_indices)/len(poly.loop_indices))
            assigned[poly.index] = 1 if name=='body' and tile==1 else 0
            for i in poly.loop_indices: uv[i].uv.x -= tile
    mesh.materials.clear()
    for mat in mats: mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index', np.array(assigned,dtype=np.int32))

    # Evaluated meshes retain vertex group indices but copied objects need their own group list.
    mapped = [roles.get(g.name) for g in ob.vertex_groups]
    cluster = [defaultdict(float) for _ in mesh.vertices]
    for v in mesh.vertices:
        for g in v.groups:
            name_for_group = mapped[g.group]
            if name_for_group: cluster[v.index][name_for_group] += g.weight
    for g in ob.vertex_groups: new.vertex_groups.new(name=g.name)
    new.vertex_groups.clear()
    groups = {joint:new.vertex_groups.new(name=joint) for joint in landmarks}
    for i, weights in enumerate(cluster):
        influence = sorted(((w,k) for k,w in weights.items() if w > 1e-6), reverse=True)[:8]
        if not influence: raise ValueError(f'{ob.name} vertex {i} has no mapped source weights')
        total = sum(w for w,_ in influence)
        for w,joint in influence: groups[joint].add([i],w/total,'REPLACE')
    if face_shapes.get(ob.name):
        new.shape_key_add(name='Basis')
        for shape, co in face_shapes[ob.name].items():
            key = new.shape_key_add(name=shape)
            key.data.foreach_set('co',co.ravel())
            key.value = 0
    skin = new.modifiers.new('Director skin', 'ARMATURE')
    skin.object = rig
    export.append(new)
    print('SKIN',name,len(mesh.vertices),len(mesh.polygons),flush=True)

# Let the director replace the default standing take with original clips or captured motion.
def local_rotation(name, axis, angle):
    bone = rig.pose.bones[name]
    rotation = bone.bone.matrix_local.to_quaternion()
    bone.rotation_mode = 'QUATERNION'
    bone.rotation_quaternion = rotation.inverted() @ Quaternion(Vector(axis),math.radians(angle)) @ rotation

for frame, breath in ((1,0),(42,1),(84,0)):
    for side, sign in (('Left',1), ('Right',-1)):
        for joint,axis,angle in ((side+'UpperArm',(0,1,0),sign*69),
                                 (side+'Forearm',(0,0,1),-sign*13),
                                 (side+'Hand',(0,1,0),sign*5)):
            local_rotation(joint,axis,angle)
            rig.pose.bones[joint].keyframe_insert('rotation_quaternion',frame=frame)
        for digit in ('Index','Middle','Ring','Little'):
            for segment, angle in enumerate((7,11,7), start=1):
                joint = side+digit+str(segment)
                local_rotation(joint,(0,1,0),sign*angle)
                rig.pose.bones[joint].keyframe_insert('rotation_quaternion',frame=frame)
    # The source leaves accessory chains pointing outwards for stationing IK controls.
    # Let the ponytail hang down behind the back and let the neckerchief rest on the shirt.
    for joint,angle in [('Hair_Ponytail1',-12),('Hair_Ponytail2',-47),('Hair_Ponytail3',-26),('Hair_Ponytail4',-9),('Scarf2',8),('Scarf3',8)]:
        local_rotation(joint,(1,0,0),angle)
        rig.pose.bones[joint].keyframe_insert('rotation_quaternion',frame=frame)
    for joint, angle in [('Chest',-.65*breath),('Neck',.4*breath)]:
        local_rotation(joint,(1,0,0),angle)
        rig.pose.bones[joint].keyframe_insert('rotation_quaternion',frame=frame)
action = rig.animation_data.action
action.name = 'Stand'
# Move the action to NLA and export the neutral bind model with the clip as an explicit take.
track = rig.animation_data.nla_tracks.new()
track.name = 'Stand'
track.strips.new('Stand',1,action)
rig.animation_data.action = None
for ob in bpy.context.view_layer.objects: ob.select_set(False)
for ob in export: ob.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.context.scene.frame_start = 1
bpy.context.scene.frame_end = 84
target.parent.mkdir(exist_ok=True,parents=True)
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,export_animations=True,
    export_animation_mode='NLA_TRACKS',export_anim_slide_to_zero=True,export_rest_position_armature=True,
    export_all_influences=True,export_morph=True,export_morph_normal=False,export_morph_tangent=False,
    export_vertex_color='MATERIAL',export_copyright=credit,export_extras=False)
raw=target.read_bytes()
length=struct.unpack_from('<I',raw,12)[0]
doc=json.loads(raw[20:20+length])
doc['asset']['extras']={'source':url,'license':'CC BY 4.0 — '+license_url,'changes':changes}
doc['asset']['copyright']=credit+' | '+changes
# The exported neutral pose starts with all optional expressions at zero, including on an empty timeline.
for mesh in doc['meshes']:
    if 'weights' in mesh: mesh['weights']=[0]*len(mesh['weights'])
# Set accessory nodes to the same relaxed orientation even when the user removes the standing clip.
binary = memoryview(raw)[28+length:]
for channel in doc['animations'][0]['channels']:
    node = doc['nodes'][channel['target']['node']]
    if channel['target']['path']!='rotation' or not node['name'].startswith(('Hair_Ponytail','Scarf')): continue
    sampler=doc['animations'][0]['samplers'][channel['sampler']]
    acc=doc['accessors'][sampler['output']]
    view=doc['bufferViews'][acc['bufferView']]
    node['rotation']=list(struct.unpack_from('<4f', binary, view.get('byteOffset',0)+acc.get('byteOffset',0)))

header=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode('utf8')
header+=b' '*((-len(header))%4)
tail=raw[20+length:]
target.write_bytes(struct.pack('<4sIII4s',b'glTF',2,20+len(header)+len(tail),len(header),b'JSON')+header+tail)
nodes=doc['nodes']
parents={child:index for index,node in enumerate(nodes) for child in node.get('children',[])}
def path(index):
    indices=[index]
    while indices[-1] in parents: indices.append(parents[indices[-1]])
    return '/'.join(nodes[i]['name'] for i in reversed(indices))
semantics=['Pelvis','Spine','Chest','Neck','Head']
semantics += [side+key for side in ('Left','Right') for key in ('Eye','Shoulder','UpperArm','Forearm','Hand','Thigh','Shin','Foot')]
joints=[{'semantic':name,'source':path(next(i for i,n in enumerate(nodes) if n['name']==name))} for name in semantics]
digest=hashlib.sha256(target.read_bytes()).hexdigest()
preset={'asset':'castglb:'+digest,'name':'Rain','sourceName':'Rain.glb','idle':'Stand','walk':'','run':'','yaw':0,'scale':1,'joints':joints,
        'faces':[{'semantic':s,'source':n} for s,n in [('smile','MouthSmile'),('brow','BrowRaise'),('blink','EyeBlink'),('mouth','JawOpen')]]}
target.with_suffix('.json').write_text(json.dumps(preset,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
print('DONE',digest,[a.get('name') for a in doc.get('animations',[])],flush=True)


