"""Export Blender Studio's Einar v1 to a self-contained skinned GLB. See Licenses/Einar.txt."""
import argparse
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Quaternion, Vector, kdtree

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--maps', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
out = args.output.resolve()
out.parent.mkdir(exist_ok=True, parents=True)
rig = bpy.data.objects['RIG-einar']
# The official release opens in 芦Details Hidden禄. Its fasteners and helper meshes have
# unevaluated transforms in that mode. Use the author's normal-quality rig before sampling.
rig.pose.bones['Properties_Character_Einar']['Quality'] = 1
rig.update_tag()
bpy.context.view_layer.update()
studio = bpy.context.scene
actor_scene = bpy.data.scenes.new('Director actor')
bones = {p.name: p for p in rig.pose.bones if p.bone.use_deform}
roles = dict(Pelvis='DEF-Thighs_Center', Spine='DEF-Spine', Chest='DEF-Chest', Neck='DEF-Neck', Head='DEF-Head')
for side, suffix in [('Left', '.L'), ('Right', '.R')]:
    for role, source in [('Eye','Eye'),('Shoulder','Shoulder'),('UpperArm','UpperArm'),('Forearm','Forearm'),
                         ('Hand','Wrist'),('Thigh','Thigh'),('Shin','Knee'),('Foot','Foot')]:
        roles[side + role] = 'DEF-' + source + suffix

# The film rig drives deform joints using ORG, STR and FK chains. Rebuild these dependencies
# as ordinary parent joints so a runtime wrist/shoulder rotation also moves attached fingers.
def deform_name(label):
    for prefix in ['ORG-', 'STR-', 'ROOT-', 'FK-', 'CTR-', 'DEF-']:
        if label.startswith(prefix):
            name = 'DEF-' + label[len(prefix):]
            if name in bones:
                return name
    return None

def parent_of(p):
    n = p.name
    direct = {'DEF-Thighs_Center': None, 'DEF-Spine':'DEF-Thighs_Center',
              'DEF-RibCage':'DEF-Spine','DEF-Chest':'DEF-RibCage','DEF-Neck':'DEF-Chest','DEF-Head':'DEF-Neck'}
    for side in ['.L','.R']:
        for name, parent in [('Shoulder','Chest'),('Robo_Shoulder','Shoulder'+side),('UpperArm','Shoulder'+side),
                             ('Forearm','UpperArm'+side),('Wrist','Forearm'+side),('Thigh','Thighs_Center'),
                             ('Knee','Thigh'+side),('Foot','Knee'+side),('Toes','Foot'+side),('Eye','Head')]:
            direct['DEF-'+name+side] = 'DEF-'+parent
    if n in direct:
        return direct[n]
    for parent in p.parent_recursive:
        match = deform_name(parent.name)
        if match and match != n:
            return match
    return 'DEF-Chest' if 'Collar' in n or 'Shoulder' in n else 'DEF-Head'

skeleton_data = bpy.data.armatures.new('Einar deform')
skeleton = bpy.data.objects.new('Einar', skeleton_data)
actor_scene.collection.objects.link(skeleton)
bpy.context.window.scene = actor_scene
bpy.context.view_layer.objects.active = skeleton
skeleton.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name, p in bones.items():
    joint = skeleton_data.edit_bones.new(name)
    joint.head = rig.matrix_world @ p.head
    joint.tail = rig.matrix_world @ p.tail
    joint.align_roll((rig.matrix_world @ p.matrix).to_3x3() @ Vector((0, 0, 1)))
for name, p in bones.items():
    parent = parent_of(p)
    if parent:
        skeleton_data.edit_bones[name].parent = skeleton_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.window.scene = studio

maps = {}
def texture(graph, name, linear):
    if name not in maps:
        im = bpy.data.images.load(str(args.maps.resolve() / (name + '.png')))
        if linear:
            im.colorspace_settings.name = 'Non-Color'
        maps[name] = im
    tex = graph.nodes.new('ShaderNodeTexImage')
    tex.image = maps[name]
    return tex.outputs['Color']

surfaces = {}
def surface(m, mechanical):
    key = (m.name, mechanical)
    if key in surfaces:
        return surfaces[key]
    name = m.name
    mat = bpy.data.materials.new('Einar ' + name)
    mat.use_nodes = True
    graph = mat.node_tree
    p = next(n for n in graph.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value = (*m.diffuse_color[:3], 1)
    metal = any(k in name for k in ['metal', 'bolt', 'steel'])
    p.inputs['Metallic'].default_value = .76 if metal else 0
    p.inputs['Roughness'].default_value = .44 if metal else .76
    base, normal = None, None
    if name == 'einar.skin':
        base = 'skin'
    elif name in ['eyes.white', 'eyes.iris','eyes.pupil']:
        base = 'eyes'
        p.inputs['Roughness'].default_value = .27
    elif name == 'einar.skin.fingers':
        normal = 'fingers-normal'
    elif mechanical:
        normal = 'arm-normal'
    elif name.startswith(('einar.jacket', 'einar.pants','einar.hat','einar.boots','einar.sweater','einar.glove','einar.fabric')):
        base, normal = 'clothing', 'clothing-normal'
    if base:
        graph.links.new(texture(graph, base, False), p.inputs['Base Color'])
    if normal:
        n = graph.nodes.new('ShaderNodeNormalMap')
        n.inputs['Strength'].default_value = .72
        graph.links.new(texture(graph, normal, True), n.inputs['Color'])
        graph.links.new(n.outputs['Normal'], p.inputs['Normal'])
    surfaces[key] = mat
    return mat

def mechanical(o):
    return any(c.name in {'einar.geometry.arm','hydraulics','bolts','hand','fasteners','arm_guard'} for c in o.users_collection)

def candidates():
    clothing = {'einar.geometry.retopo','boots','human_hand','jacket','pants','sweater','new_inner_mouth'}
    for o in studio.objects:
        if o.type != 'MESH' or o.hide_render or not len(o.material_slots):
            continue
        if 'cornea' in o.name or 'meniscus' in o.name or 'plica' in o.name:
            continue
        if mechanical(o) or any(c.name in clothing for c in o.users_collection):
            yield o

source_objects = list(candidates())
for o in source_objects:
    for mod in o.modifiers:
        if mod.type == 'SUBSURF':
            mod.levels = 2 if o.name == 'GEO-einar_head' else min(1, mod.render_levels)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
copies = {}
skin_samples = []
unweighted = []
def rigid_bone(o):
    if 'boot_sole' in o.name:
        return 'DEF-Foot' + o.name[-2:]
    if 'teeth' in o.name:
        return 'DEF-Jaw' if 'lower' in o.name else 'DEF-Head'
    if o.name.startswith('GEO-eye.'):
        return 'DEF-Eye'+o.name[-2:]
    while o and o != rig:
        for c in o.constraints:
            if c.type != 'ARMATURE':
                continue
            for t in c.targets:
                if t.target != rig:
                    continue
                p = rig.pose.bones.get(t.subtarget)
                if p:
                    for a in [p]+list(p.parent_recursive):
                        match = deform_name(a.name)
                        if match:
                            return match
        o = o.parent
    return None

def bind(o):
    w = o.matrix_world.copy()
    o.parent = skeleton
    o.matrix_world = w
    mod = o.modifiers.new('Skin', 'ARMATURE')
    mod.object = skeleton

def weights(o, label):
    return o.vertex_groups.get(label) or o.vertex_groups.new(name=label)

def positions(me):
    a = np.empty(len(me.vertices)*3, dtype=np.float32)
    me.vertices.foreach_get('co', a)
    return a.reshape((-1, 3))

for src in source_objects:
    evaluated = src.evaluated_get(dg)
    mesh = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=dg)
    if not mesh.polygons:
        continue
    dest = bpy.data.objects.new(src.name.removeprefix('GEO-'), mesh)
    actor_scene.collection.objects.link(dest)
    dest.matrix_world = evaluated.matrix_world.copy()
    copies[src] = dest
    for i, m in enumerate(list(mesh.materials)):
        if m:
            mesh.materials[i] = surface(m, mechanical(src))
    uv = mesh.uv_layers.active
    for layer in mesh.uv_layers:
        if layer.active_render:
            uv = layer
            break
    if uv:
        keep = uv.name
        for label in list(mesh.uv_layers.keys()):
            if label != keep:
                mesh.uv_layers.remove(mesh.uv_layers[label])
        if mechanical(src):
            uv = mesh.uv_layers[keep]
            for loop in uv.data:
                u, v = loop.uv
                tile = max(0,min(3,math.floor(u)))
                loop.uv = ((u-math.floor(u)+tile%2)*.5, (v-math.floor(v)+tile//2)*.5)
    for label in list(mesh.color_attributes.keys()):
        mesh.color_attributes.remove(mesh.color_attributes[label])
    by_index = {g.index:g.name for g in src.vertex_groups if g.name in bones}
    for g in src.vertex_groups:
        dest.vertex_groups.new(name=g.name)
    missing = []
    for vert in mesh.vertices:
        row = [(by_index[g.group],g.weight) for g in vert.groups if g.group in by_index and g.weight>.0001]
        if row:
            if src.name in {'GEO-einar_pants_main','GEO-einar_jacket_main','GEO-einar_hat','GEO-einar_glove','GEO-einar_head',
                            'GEO-einar_boot_main.L','GEO-einar_boot_main.R','GEO-einar_fingers'}:
                skin_samples.append((dest.matrix_world @ vert.co,row))
        else:
            missing.append(vert.index)
    if missing:
        unweighted.append((src,dest,missing))
    bind(dest)

# Surface-bound straps, seams and buckles inherit the surrounding authored clothing weights.
tree = kdtree.KDTree(len(skin_samples))
for i,(pos, _) in enumerate(skin_samples):
    tree.insert(pos,i)
tree.balance()
for src,dest,indices in unweighted:
    rigid = rigid_bone(src)
    if mechanical(src) and any(label in src.name for label in ['hoses','electrical_wires','wires_motor','zip_tie']):
        # The film drives hose ends with hooks. Skin the hose along the shoulder, upper arm
        # and forearm so each end follows its own segment when the director lowers the arm.
        spans = ['DEF-Shoulder.L','DEF-UpperArm.L','DEF-Forearm.L','DEF-Wrist.L']
        for i in indices:
            pt = dest.matrix_world @ dest.data.vertices[i].co
            distances = []
            for label in spans:
                a, b = (rig.matrix_world @ v for v in (bones[label].head,bones[label].tail))
                ab = b-a
                projected = max(0,min(1,(pt-a).dot(ab)/ab.length_squared))
                distances.append(((pt-a-ab*projected).length_squared,label))
            best = sorted(distances)[:2]
            # A 25 mm band lets rubber lines bend across each metal joint.
            factor = math.exp(-min(50,(best[1][0]-best[0][0])/(.025*.025)))
            for label,w in [(best[0][1],1/(1+factor)),(best[1][1],factor/(1+factor))]:
                if w>.0001:
                    weights(dest,label).add([i],w,'REPLACE')
        continue
    if not rigid and mechanical(src):
        mid = sum((src.matrix_world @ Vector(v) for v in src.bound_box),Vector()) / 8
        names = [n for n in bones if n.endswith('.L') and any(k in n for k in ('Shoulder','Forearm','UpperArm','Wrist','Finger'))]
        def distance(n):
            a,b = (rig.matrix_world @ v for v in [bones[n].head,bones[n].tail])
            ab = b-a
            proj = max(0,min(1,(mid-a).dot(ab)/max(ab.length_squared,1e-12)))
            return (a+ab*proj-mid).length_squared
        rigid = min(names,key=distance)
    if rigid:
        weights(dest,rigid).add(indices,1,'REPLACE')
    else:
        for index in indices:
            _, nearest, _ = tree.find(dest.matrix_world @ dest.data.vertices[index].co)
            for label, w in skin_samples[nearest][1]:
                weights(dest,label).add([index],w,'REPLACE')

# Export sampled author groom strands as tapered triangular tubes. Ribbons seen edge-on
# disappear, while triangular strands keep their silhouette from the reverse camera.
grooms = []
hair_mats = []
for i,c in enumerate([(.145,.105,.086),(.255,.201,.173),(.365,.319,.277),(.085,.065,.052)]):
    m=bpy.data.materials.new('Einar hair '+str(i));m.diffuse_color=(*c,1);m.use_nodes=True
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Base Color'].default_value=(*c,1);bs.inputs['Roughness'].default_value=.62
    hair_mats.append(m)

def groom_geometry(o):
    evaluated = o.evaluated_get(dg)
    data = evaluated.data
    stride = 4 if 'lashes' in o.name or 'eyebrow' in o.name else 8
    select=[]; faces=[]; palette=[]
    points = np.empty((len(data.points),3),dtype=np.float32)
    data.attributes['position'].data.foreach_get('vector',points.ravel())
    radii=np.empty(len(points),dtype=np.float32)
    data.attributes['radius'].data.foreach_get('value',radii)
    for i in range(0,len(data.curves),stride):
        curve=data.curves[i]
        first=curve.first_point_index
        count=curve.points_length
        indices=np.unique(np.linspace(first,first+count-1,min(7,count),dtype=np.int32))
        if len(indices)<2:
            continue
        p=points[indices]
        direction=np.gradient(p,axis=0);direction/=np.maximum(np.linalg.norm(direction,axis=1)[:,None],1e-9)
        u=np.cross(direction,[0,1,0]);small=np.linalg.norm(u,axis=1)<.1
        u[small]=np.cross(direction[small],[1,0,0]);u/=np.maximum(np.linalg.norm(u,axis=1)[:,None],1e-9)
        v=np.cross(direction,u)
        radius=np.maximum(.000018,radii[indices])*math.sqrt(stride)*1.28
        start=len(select)
        for j in range(len(p)):
            for a in range(3):
                ang=a*math.tau/3
                select.append(p[j]+(u[j]*math.cos(ang)+v[j]*math.sin(ang))*radius[j])
        for j in range(len(p)-1):
            for k in range(3):
                ix=start+j*3
                faces.append((ix+k,ix+(k+1)%3,ix+3+(k+1)%3,ix+3+k))
                palette.append((i//stride*37)%4)
    return np.array(select,dtype=np.float32),faces,palette

for src in bpy.data.collections['einar.hair'].objects:
    if src.type!='CURVES' or any(k in src.name for k in ['messy','_ears','_nose']):
        continue
    coords,faces,palette=groom_geometry(src)
    mesh=bpy.data.meshes.new(src.name);mesh.from_pydata(coords.tolist(),[],faces);mesh.update()
    for m in hair_mats:
        mesh.materials.append(m)
    mesh.polygons.foreach_set('material_index',palette)
    dest=bpy.data.objects.new(src.name.removeprefix('GEO-'),mesh)
    actor_scene.collection.objects.link(dest);dest.matrix_world=src.matrix_world.copy()
    weights(dest,'DEF-Head').add(list(range(len(coords))),1,'REPLACE');bind(dest)
    grooms.append((src,dest))

# Bake the studio's authored single-frame poses into topology-matched head and tooth shapes.
basis={p.name:p.matrix_basis.copy() for p in rig.pose.bones}
saved_props={(p.name,k):v for p in rig.pose.bones for k,v in p.items() if isinstance(v,(int,float))}
shapes=[]
for key,action,frame in [('EyeBlink','Face_eyes_closed',180),('MouthSmile','Face_content',40),('BrowRaise','Face_scared',30),('JawOpen','RIG-Einar_JawOpen',15)]:
    for p in rig.pose.bones:
        p.matrix_basis=basis[p.name]
    for (n,k),val in saved_props.items():
        rig.pose.bones[n][k]=val
    rig.pose.apply_pose_from_action(bpy.data.actions[action],evaluation_time=frame)
    rig.update_tag();bpy.context.view_layer.update()
    changed=[]
    for src,dest in copies.items():
        if src.name not in ['GEO-einar_head','GEO-einar_teeth_lower','GEO-einar_tongue']:
            continue
        e=src.evaluated_get(dg);mesh=e.to_mesh()
        a=positions(mesh)
        if e.matrix_world!=dest.matrix_world:
            transform=np.array(dest.matrix_world.inverted()@e.matrix_world)
            a=(a@transform[:3,:3].T+transform[:3,3]).astype('f')
        e.to_mesh_clear()
        if len(a)!=len(dest.data.vertices) or np.linalg.norm(a-positions(dest.data),axis=1).max()<.00005:
            continue
        if not dest.data.shape_keys:
            dest.shape_key_add(name='Basis')
        shape=dest.shape_key_add(name=key,from_mix=False);shape.data.foreach_set('co',a.ravel());changed.append(dest.name)
    # Bake facial grooms with their parent skin where the source deforms them.
    for src,dest in grooms:
        if 'hair' in src.name and 'eyebrow' not in src.name:
            continue
        a,_,_=groom_geometry(src)
        if len(a)==len(dest.data.vertices) and np.linalg.norm(a-positions(dest.data),axis=1).max()>.00005:
            if not dest.data.shape_keys:
                dest.shape_key_add(name='Basis')
            dest.shape_key_add(name=key,from_mix=False).data.foreach_set('co',a.ravel());changed.append(dest.name)
    if changed:
        shapes.append(key)
    print('source pose',key,changed,flush=True)

# Lower the arms into a resting stance. Keep the T pose as the bind pose for BVH retargeting.
bpy.context.window.scene=actor_scene
for suffix, degrees in [('.L',70),('.R',-70)]:
    p=skeleton.pose.bones['DEF-UpperArm'+suffix]
    R=p.bone.matrix_local.to_quaternion()
    p.rotation_quaternion=R.inverted()@Quaternion((0,1,0),math.radians(degrees))@R
    for f in (1,49):
        p.keyframe_insert('rotation_quaternion',frame=f)
skeleton.animation_data.action.name='Resting stance'
actor_scene.frame_start=1;actor_scene.frame_end=49;actor_scene.render.fps=24;actor_scene.frame_set(1)
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',use_active_scene=True,export_skins=True,export_morph=True,
                         export_morph_normal=False,export_vertex_color='NONE',export_animations=True,
                         export_animation_mode='ACTIVE_ACTIONS',export_force_sampling=False,export_frame_range=True,
                         export_yup=True,export_cameras=False,export_lights=False)
# Write the credit where the client reads it when exporting a project package.
raw=out.read_bytes();size=struct.unpack_from('<I',raw,12)[0];doc=json.loads(raw[20:20+size]);binary=raw[28+size:]
source='https://studio.blender.org/characters/einar/v1/'
doc['asset']['copyright']='Einar Rig (CC-BY) Blender Foundation | studio.blender.org. Director Studio adaptation of skinning, groom, materials, face poses and resting stance.'
doc['asset']['extras']={'source':source,'license':'Creative Commons Attribution 4.0 International (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/'}
doc['animations'][0]['name']='Resting stance'
# Blender's exporter can leave a baked shape selected after inspecting the last pose.
# The rest pose must be the unmodified Basis; the director sets each expression's weight.
for mesh in doc['meshes']:
    if 'weights' in mesh:
        mesh['weights'] = [0] * len(mesh['weights'])
js=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode();js+=b' '*((-len(js))%4)
out.write_bytes(b'glTF'+struct.pack('<II',2,28+len(js)+len(binary))+struct.pack('<II',len(js),0x4e4f534a)+js+struct.pack('<II',len(binary),0x004e4942)+binary)
paths={}
def visit(index,prefix):
    node=doc['nodes'][index]
    path='/'.join(filter(None,[prefix,node['name']]))
    paths[node['name']]=path
    for child in node.get('children',[]):
        visit(child,path)
for index in doc['scenes'][doc['scene']]['nodes']:
    visit(index,'')
config=dict(name='Einar',sourceName='Einar.glb',asset='castglb:'+hashlib.sha256(out.read_bytes()).hexdigest(),yaw=0,scale=1,
            idle='Resting stance',walk='Resting stance',run='Resting stance',joints=[dict(semantic=role,source=paths[name]) for role,name in roles.items()],
            faces=[dict(semantic=k,source=n) for k,n in [('blink','EyeBlink'),('smile','MouthSmile'),('brow','BrowRaise'),('mouth','JawOpen')] if n in shapes])
out.with_suffix('.json').write_text(json.dumps(config,indent=2,ensure_ascii=False)+'\n',encoding='utf8')

