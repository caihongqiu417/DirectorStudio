"""将 Blender Studio《Sprite Fright》的 Ellie v1 转为片场可编辑演员。

使用 Blender 5.0.1 后台运行，完整命令与 CC BY 4.0 署名在
Assets/StreamingAssets/Licenses/ElliePerformance.txt。
"""

import argparse
import hashlib
import json
import math
import os
import struct
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

SOURCE_SHA256 = "3dd235218725a9e68890073bbeacb4820f9b34db65d44f80c31bb88696a3c54c"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--source", required=True, type=Path, help="作者发布的 Ellie v1 .blend 文件")
parser.add_argument("--output", required=True, type=Path, help="派生角色的目标 .glb 路径")
parser.add_argument("--report", type=Path, help="可选，保存源材质、实际骨骼与表情形变的 JSON 记录")
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
source = args.source.resolve()
output = args.output.resolve()
if output.suffix.lower() != ".glb":
    parser.error("--output 需指定 .glb 文件")
if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA256:
    parser.error("--source 与官方 Ellie v1 的 SHA-256 不符，请核对许可文件中的下载地址")
if args.report and args.report.resolve() in (source, output):
    parser.error("--report 应使用单独的 JSON 文件")
output.parent.mkdir(parents=True, exist_ok=True)
scratch = tempfile.TemporaryDirectory(prefix="ellie-", dir=output.parent)
dest = Path(scratch.name) / "Ellie.glb"

bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
scene = bpy.context.scene
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
rig = bpy.data.objects["RIG-Ellie"]
collection = bpy.data.collections.new("Ellie · performance")
scene.collection.children.link(collection)
used = []
for ob in list(bpy.data.objects):
    if not ob.name.startswith("GEO-ellie_") or ob.type != "MESH" or not ob.data.materials:
        continue
    if ob.hide_render and ob.name != "GEO-ellie_hair":
        continue
    if "hair." in ob.name or "hair_cut" in ob.name or "helper" in ob.name or "deformer" in ob.name:
        continue
    used.append(ob)
    for mod in ob.modifiers:
        if mod.type == "SUBSURF":
            mod.levels = (
                2
                if ob.name in ["GEO-ellie_head", "GEO-ellie_eye.R", "GEO-ellie_eye.L"]
                else min(1, mod.render_levels)
            )
# 眼球的程序虹膜读两套 UV。先用原节点烘焙颜色，再把贴图交给 GLB 材质。
eye = bpy.data.objects["GEO-ellie_eye.L"]
eye_image = bpy.data.images.new("Ellie · baked iris", width=512, height=512)
for material in eye.data.materials:
    nt = material.node_tree
    principled = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    surf = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    emit = nt.nodes.new("ShaderNodeEmission")
    if principled and principled.inputs["Base Color"].links:
        nt.links.new(principled.inputs["Base Color"].links[0].from_socket, emit.inputs[0])
    else:
        emit.inputs[0].default_value = (
            principled.inputs["Base Color"].default_value if principled else material.diffuse_color
        )
    nt.links.new(emit.outputs[0], surf.inputs["Surface"])
    image_node = nt.nodes.new("ShaderNodeTexImage")
    image_node.image = eye_image
    nt.nodes.active = image_node
bpy.ops.object.select_all(action="DESELECT")
eye.select_set(True)
bpy.context.view_layer.objects.active = eye
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
bpy.ops.object.bake(type="EMIT", margin=8, use_clear=True)
eye_image.filepath_raw = str(dest.parent / "iris.png")
eye_image.file_format = "PNG"
eye_image.save()
eye_image.pack()


def coordinates(mesh):
    a = np.empty(len(mesh.vertices) * 3, dtype="f")
    mesh.vertices.foreach_get("co", a)
    return a.reshape((-1, 3))


def evaluated(ob):
    return ob.evaluated_get(bpy.context.evaluated_depsgraph_get())


def clone(ob):
    eo = evaluated(ob)
    return bpy.data.meshes.new_from_object(
        eo, preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get()
    )


# 从作者的挥手姿势保留肩、手腕和手指。头部和躯干回到中立姿势，方便同机位调眼和嘴。
neutral_basis = {b.name: b.matrix_basis.copy() for b in rig.pose.bones}
wave = bpy.data.actions["pose_wave"]
rig.pose.apply_pose_from_action(wave, evaluation_time=wave.frame_range[0])
for bone in rig.pose.bones:
    label = bone.name.casefold()
    if (
        not any(
            term in label
            for term in [
                "shoulder",
                "upperarm",
                "forearm",
                "elbow",
                "hand",
                "finger",
                "thumb",
                "index",
                "ring",
                "pinky",
                "wrist",
                "middle",
                "clavicle",
            ]
        )
        or "kerchief" in label
    ):
        bone.matrix_basis = neutral_basis[bone.name]
rig.update_tag()
bpy.context.view_layer.update()
basis = {b.name: b.matrix_basis.copy() for b in rig.pose.bones}
props = {(b.name, k): v for b in rig.pose.bones for k, v in b.items() if isinstance(v, (int, float))}


def restore():
    for bone in rig.pose.bones:
        bone.matrix_basis = basis[bone.name]
    for (name, k), value in props.items():
        rig.pose.bones[name][k] = value
    rig.update_tag()
    bpy.context.view_layer.update()


for b in rig.data.bones:
    try:
        b.select = False
    except AttributeError:
        pass

# 头、皮肤和徽章沿用内嵌图，布料的程序节点以作者视口色转换。
materials = {}


def surface(m):
    if m.name in materials:
        return materials[m.name]
    out = bpy.data.materials.new("Studio · " + m.name)
    out.use_nodes = True
    materials[m.name] = out
    bs = next(n for n in out.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = m.diffuse_color
    bs.inputs["Roughness"].default_value = 0.43 if "eye" in m.name else 0.82
    if any(k in m.name for k in ["metal", "gold", "earrings"]):
        bs.inputs["Metallic"].default_value = 0.55
        bs.inputs["Roughness"].default_value = 0.32
    tex = None
    if m.name in ("ellie.eyes", "ellie.eyes_pupils"):
        tex = eye_image
    if m.name in ("ellie.head", "ellie.head_lips"):
        tex = bpy.data.images["ellie.head"]
    if m.name == "ellie.skin":
        tex = bpy.data.images["ellie.skin"]
    if m.name.startswith("ellie.pins_") and m.name != "ellie.pins_underside":
        tex = bpy.data.images["ellie_pins"]
    if m.name == "ellie.hair_mesh":
        # 头发的蜜棕色存于组节点，作者的通用视口色接近黑色。
        group = next(n for n in m.node_tree.nodes if n.type == "GROUP" and n.inputs.get("Base Color"))
        bs.inputs["Base Color"].default_value = group.inputs["Base Color"].default_value
    if tex:
        node = out.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = tex
        out.node_tree.links.new(node.outputs["Color"], bs.inputs["Base Color"])
    return out


copies = {}
base = {}
weights_by_ob = {}
bones = set()
for ob in used:
    mesh = clone(ob)
    dest_ob = bpy.data.objects.new(ob.name.replace("GEO-ellie_", "Ellie "), mesh)
    collection.objects.link(dest_ob)
    dest_ob.matrix_world = ob.matrix_world.copy()
    copies[ob] = dest_ob
    base[ob] = coordinates(mesh).copy()
    # GLB 材质读一套 UV。制作过程中的辅助图层留在源文件。
    primary = mesh.uv_layers.get("UVMap") or mesh.uv_layers.active
    if primary:
        keep = primary.name
        for name in list(mesh.uv_layers.keys()):
            if name != keep:
                mesh.uv_layers.remove(mesh.uv_layers[name])
    for name in list(mesh.color_attributes.keys()):
        mesh.color_attributes.remove(mesh.color_attributes[name])
    for i, m in enumerate(list(mesh.materials)):
        mesh.materials[i] = surface(m) if m else None
    groups = {
        g.index: g.name
        for g in ob.vertex_groups
        if g.name in rig.data.bones and rig.data.bones[g.name].use_deform
    }
    weights = []
    for vert in mesh.vertices:
        row = sorted(
            (
                (groups[g.group], float(g.weight))
                for g in vert.groups
                if g.group in groups and g.weight > 0.0005
            ),
            key=lambda t: -t[1],
        )[:4]
        if not row:
            fallback = (
                "DEF-Head"
                if "DEF-Head" in rig.data.bones
                else next(iter(groups.values()), "DEF-Spine1")
            )
            row = [(fallback, 1)]
        total = sum(w for _, w in row)
        weights.append([(n, w / total) for n, w in row])
        bones.update(n for n, w in row)
    weights_by_ob[ob] = weights
    # 在写精简骨架的权重前，清掉沿用旧变形骨编号的顶点组。
    for i in range(len(ob.vertex_groups)):
        dest_ob.vertex_groups.new(name="old" + str(i))
    dest_ob.vertex_groups.clear()
# 用同一拓扑的中立形状记录位移；五个姿势均由 Blender 对原绑定求值。
states = ["eyemask_closed", "Mouth_Aa", "mouth_Oo", "mouth_smileclosed", "face_scared"]
changes = {}
for state in states:
    restore()
    action = bpy.data.actions[state]
    rig.pose.apply_pose_from_action(action, evaluation_time=action.frame_range[0])
    rig.update_tag()
    bpy.context.view_layer.update()
    changed = {}
    for ob in used:
        eo = evaluated(ob)
        mesh = eo.to_mesh()
        a = coordinates(mesh)
        eo.to_mesh_clear()
        if len(a) != len(base[ob]):
            raise RuntimeError("Pose changes topology: " + ob.name)
        delta = float(np.linalg.norm(a - base[ob], axis=1).max())
        if delta < 0.00002:
            continue
        dst = copies[ob]
        if not dst.data.shape_keys:
            dst.shape_key_add(name="Basis")
        key = dst.shape_key_add(name=state, from_mix=False)
        key.data.foreach_set("co", a.ravel())
        changed[dst.name] = round(delta, 7)
    changes[state] = changed
restore()
# 新骨架的绑定姿势取自求值后的原变形骨。控制器、驱动和粒子系统保留在官方原件。
arm = bpy.data.armatures.new("Ellie · deform")
skeleton = bpy.data.objects.new("Ellie", arm)
collection.objects.link(skeleton)
skeleton.matrix_world = rig.matrix_world.copy()
bpy.ops.object.select_all(action="DESELECT")
skeleton.select_set(True)
bpy.context.view_layer.objects.active = skeleton
bpy.ops.object.mode_set(mode="EDIT")
ed = {}
for name in sorted(bones):
    pose = rig.pose.bones.get(name)
    if pose is None:
        raise RuntimeError("No source joint " + name)
    eb = arm.edit_bones.new(name)
    eb.head = pose.head
    eb.tail = pose.tail
    if (eb.tail - eb.head).length < 0.0001:
        eb.tail = eb.head + Vector((0, 0.002, 0))
    eb.align_roll(pose.matrix.to_3x3() @ Vector((0, 0, 1)))
    ed[name] = eb
for name, eb in ed.items():
    parent = rig.pose.bones[name].parent
    while parent is not None and parent.name not in bones:
        parent = parent.parent
    if parent is not None:
        eb.parent = ed[parent.name]
bpy.ops.object.mode_set(mode="OBJECT")
for ob, dst in copies.items():
    world = dst.matrix_world.copy()
    dst.parent = skeleton
    dst.matrix_world = world
    grp = {
        name: dst.vertex_groups.new(name=name)
        for name in sorted({n for row in weights_by_ob[ob] for n, w in row})
    }
    for i, row in enumerate(weights_by_ob[ob]):
        for name, w in row:
            grp[name].add([i], w, "REPLACE")
    mod = dst.modifiers.new("Deform", "ARMATURE")
    mod.object = skeleton
# 在原马尾的六根真实变形骨上制作一段新的回摆动作，供片场调试。
chain = [skeleton.pose.bones.get("DEF-Ponytail" + str(i)) for i in range(1, 7)]
for frame, degrees in [(1, 0), (12, 17), (23, -8), (36, 0)]:
    for i, b in enumerate(chain):
        if not b:
            continue
        b.rotation_mode = "XYZ"
        b.rotation_euler.y = math.radians(degrees * (0.23 + i * 0.08))
        b.rotation_euler.z = math.radians(degrees * (0.09 + i * 0.09))
        b.keyframe_insert("rotation_euler", frame=frame)
if skeleton.animation_data and skeleton.animation_data.action:
    skeleton.animation_data.action.name = "Ponytail · settle"
scene.frame_start = 1
scene.frame_end = 36
scene.render.fps = 24
scene.frame_set(1)
bpy.ops.object.select_all(action="DESELECT")
for dst in copies.values():
    dst.select_set(True)
skeleton.select_set(True)
bpy.context.view_layer.objects.active = skeleton
bpy.ops.export_scene.gltf(
    filepath=str(dest),
    export_format="GLB",
    use_selection=True,
    export_skins=True,
    export_morph=True,
    export_morph_normal=False,
    export_vertex_color="NONE",
    export_animations=True,
    export_animation_mode="ACTIVE_ACTIONS",
    export_force_sampling=True,
    export_frame_range=True,
    export_yup=True,
    export_cameras=False,
    export_lights=False,
)
if args.report:
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(
        json.dumps(
            dict(
                source="Ellie, Sprite Fright, Blender Studio",
                poses=changes,
                meshCount=len(used),
                deformBones=sorted(bones),
                hairChain=[b.name for b in chain if b],
                materials=list(materials.keys()),
                originalVertexCounts={o.name: len(base[o]) for o in used},
            ),
            indent=2,
        ),
        encoding="utf8",
    )
# 给导出器合成的活动动作命名，再核对每条曲线与绑定姿势的差值。
raw = dest.read_bytes()
size = struct.unpack_from("<I", raw, 12)[0]
doc = json.loads(raw[20 : 20 + size])
if not doc.get("animations"):
    raise RuntimeError("导出器未写出马尾动画，请核对 Blender 与 glTF 导出器版本")
binary = raw[size + 28 :]
action = doc["animations"][0]
action["name"] = "Ponytail settle"
# Blender 对每根变形骨采样；与绑定姿势完全相同的曲线对可见动作没有贡献。
keep = []
samplers = []
for channel in action["channels"]:
    target = channel["target"]
    sampler = action["samplers"][channel["sampler"]]
    accessor = doc["accessors"][sampler["output"]]
    view = doc["bufferViews"][accessor["bufferView"]]
    width = {"VEC3": 3, "VEC4": 4}[accessor["type"]]
    values = np.ndarray(
        (accessor["count"], width),
        dtype="<f4",
        buffer=binary,
        offset=view.get("byteOffset", 0) + accessor.get("byteOffset", 0),
        strides=(view.get("byteStride", width * 4), 4),
    )
    prop = target["path"]
    rest = doc["nodes"][target["node"]].get(
        prop, {"translation": [0] * 3, "scale": [1] * 3, "rotation": [0, 0, 0, 1]}[prop]
    )
    error = np.max(np.abs(values - rest))
    if prop == "rotation":
        error = min(error, np.max(np.abs(values + rest)))
    if error < 0.00001:
        continue
    channel["sampler"] = len(samplers)
    samplers.append(sampler)
    keep.append(channel)
action.update(samplers=samplers, channels=keep)
doc["asset"]["copyright"] = (
    "Ellie from Sprite Fright © Blender Foundation / Blender Studio. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/"
)
doc["asset"]["extras"] = {
    "source": "https://studio.blender.org/characters/ellie/v1/",
    "publisher": "Demeter Dzadik",
    "changes": "Deform rig, evaluated pose morphs, PBR material adaptation, mesh hair, newly authored ponytail animation.",
}
js = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode("utf8")
js += b" " * ((-len(js)) % 4)
dest.write_bytes(
    b"glTF"
    + struct.pack("<II", 2, 28 + len(js) + len(binary))
    + struct.pack("<II", len(js), 0x4E4F534A)
    + js
    + struct.pack("<II", len(binary), 0x004E4942)
    + binary
)
os.replace(dest, output)
scratch.cleanup()
print(
    "ELLIE_EXPORT",
    output,
    output.stat().st_size,
    len(bones),
    len(used),
    hashlib.sha256(output.read_bytes()).hexdigest(),
)
