"""Convert the original film rig and particle groom for the Director Studio travel-costume audition."""

from pathlib import Path
import bpy, json, math, hashlib, struct
import numpy as np
from mathutils import Vector, Quaternion, kdtree

import sys

p = Path(sys.argv[-1]).resolve()
slots = json.loads(
    Path(__file__).with_name("material_slots.json").read_text(encoding="utf8")
)
rig = bpy.data.objects["rig"]
scene = bpy.context.scene
srcs = list(bpy.data.collections["sintel_backpack"].objects)
cloth = [
    o
    for o in srcs
    if o.type == "MESH"
    and not any(t in o.name for t in ["emit", "hair", "cornea", "tearline"])
]
grooms = [
    "GEO-sintel_hair_emit",
    "GEO-emit_lash_top",
    "GEO-emit_lash_btm",
    "GEO-emit_brows",
]
# The film uses old Blender layers; excluded eyelash emitters otherwise return empty particle paths.
for src in srcs:
    if src.name not in scene.collection.objects:
        scene.collection.objects.link(src)
    src.hide_viewport = False
    src.hide_set(False)
for label in grooms:
    for m in bpy.data.objects[label].modifiers:
        if m.type == "PARTICLE_SYSTEM":
            m.show_viewport = True
for o in cloth:
    for m in o.modifiers:
        if m.type in ("SUBSURF", "MULTIRES"):
            m.show_viewport = True
            m.levels = min(
                2 if o.name in ["GEO-body", "GEO-eyeballs", "GEO-body_mouth"] else 1,
                m.render_levels,
            )
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
dst = bpy.data.scenes.new("Sintel")
bones = {p.name: p for p in rig.pose.bones if p.bone.use_deform}
roles = {
    "Pelvis": "DEF-spine.01",
    "Spine": "DEF-spine.02",
    "Chest": "DEF-spine.04",
    "Neck": "DEF-neck.01",
    "Head": "DEF-neck.03",
}
for side, suf in [("Left", "L"), ("Right", "R")]:
    for k, n in [
        ("Eye", "eye.S"),
        ("Shoulder", "shoulder.S"),
        ("UpperArm", "upper_arm.S.01"),
        ("Forearm", "forearm.S.01"),
        ("Hand", "hand.S"),
        ("Thigh", "thigh.S.01"),
        ("Shin", "shin.S.01"),
        ("Foot", "foot.S"),
    ]:
        roles[side + k] = "DEF-" + n.replace(".S", "." + suf)
deform = bpy.data.armatures.new("Sintel")
actor = bpy.data.objects.new("Sintel", deform)
dst.collection.objects.link(actor)
bpy.context.window.scene = dst
bpy.context.view_layer.objects.active = actor
actor.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
for n, pb in bones.items():
    b = deform.edit_bones.new(n)
    b.head = rig.matrix_world @ pb.head
    b.tail = rig.matrix_world @ pb.tail
    b.align_roll((rig.matrix_world @ pb.matrix).to_3x3() @ Vector((0, 0, 1)))


def parent(n):
    pelvis = "DEF-spine.01"
    if n == pelvis:
        return None
    special = {
        "DEF-spine.02": pelvis,
        "DEF-spine.03": "DEF-spine.02",
        "DEF-spine.04": "DEF-spine.03",
        "DEF-neck.01": "DEF-spine.04",
        "DEF-neck.02": "DEF-neck.01",
        "DEF-neck.03": "DEF-neck.02",
    }
    for s in ["L", "R"]:
        for a, b in [
            ("shoulder.S", "spine.04"),
            ("upper_arm.S.01", "shoulder.S"),
            ("upper_arm.S.02", "upper_arm.S.01"),
            ("forearm.S.01", "upper_arm.S.02"),
            ("forearm.S.02", "forearm.S.01"),
            ("hand.S", "forearm.S.02"),
            ("thigh.S.01", "spine.01"),
            ("thigh.S.02", "thigh.S.01"),
            ("shin.S.01", "thigh.S.02"),
            ("shin.S.02", "shin.S.01"),
            ("foot.S", "shin.S.02"),
            ("eye.S", "neck.03"),
            # These eyelid chains were driven by the film control rig. Both follow the skull
            # after conversion; gaze rotates the eyeball, while blinks use the baked face shape.
            ("eyelid.01.S", "neck.03"),
            ("eyelid.05.S", "neck.03"),
        ]:
            special["DEF-" + a.replace(".S", "." + s)] = "DEF-" + b.replace(
                ".S", "." + s
            )
    if n in special:
        return special[n]
    for a in bones[n].parent_recursive:
        cand = a.name.replace("ORG-DLT-", "DEF-").replace("ORG-", "DEF-")
        for label in (cand, cand + ".01"):
            if label in bones and label != n:
                return label
    return (
        "DEF-neck.03"
        if any(x in n.lower() for x in ["lip", "brow", "nose", "eye", "jaw"])
        else pelvis
    )


for n in bones:
    par = parent(n)
    if par in bones:
        deform.edit_bones[n].parent = deform.edit_bones[par]
bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.window.scene = scene
surfaces = {}
maps = {}


def surface(m):
    if m.name in surfaces:
        return surfaces[m.name]
    name = m.name
    out = bpy.data.materials.new("Sintel " + name)
    surfaces[name] = out
    out.use_nodes = True
    g = out.node_tree
    bs = next(n for n in g.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (*m.diffuse_color[:3], 1)
    bs.inputs["Roughness"].default_value = 0.73
    imgs = slots.get(name, [])
    base = next((im for im, uv, mode, op in imgs if mode & 1), None)
    normal = None
    if name in ("Sintel_Skin1_layer", "Sintel_Skin"):
        base = "sintel_skin_diff.png"
        normal = "skin-normal.png"
        bs.inputs["Roughness"].default_value = 0.55
    if name == "sintel_eye_sclera":
        base = "sintel_eyeball_diff.png"
        bs.inputs["Roughness"].default_value = 0.27
    if name in ("sweater_main", "sweater_straps", "sweater_sleeves"):
        normal = "sintel_sweater_normal.png.jpg"
    if "metal" in name:
        bs.inputs["Metallic"].default_value = 0.71
        bs.inputs["Roughness"].default_value = 0.43
    for key, norm in [(base + ".jpg" if base else None, False), (normal, True)]:
        if not key:
            continue
        if key not in maps:
            im = bpy.data.images.load(str(p / "maps" / key))
            im.colorspace_settings.name = "Non-Color" if norm else "sRGB"
            maps[key] = im
        tex = g.nodes.new("ShaderNodeTexImage")
        tex.image = maps[key]
        if norm:
            nm = g.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = 0.65
            g.links.new(tex.outputs["Color"], nm.inputs["Color"])
            g.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
        else:
            g.links.new(tex.outputs["Color"], bs.inputs["Base Color"])
    return out


copies = {}
samples = []
needs = []


def grp(o, name):
    return o.vertex_groups.get(name) or o.vertex_groups.new(name=name)


def bind(o):
    w = o.matrix_world.copy()
    o.parent = actor
    o.matrix_world = w
    mod = o.modifiers.new("Deform", "ARMATURE")
    mod.object = actor


for o in cloth:
    e = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(e, preserve_all_data_layers=True, depsgraph=dg)
    ob = bpy.data.objects.new(o.name.removeprefix("GEO-"), me)
    dst.collection.objects.link(ob)
    ob.matrix_world = e.matrix_world.copy()
    copies[o] = ob
    for i, m in enumerate(list(me.materials)):
        if m:
            me.materials[i] = surface(m)
    keep = next((l.name for l in me.uv_layers if l.active_render), None)
    for name in list(me.uv_layers.keys()):
        if name != keep:
            me.uv_layers.remove(me.uv_layers[name])
    for name in list(me.color_attributes.keys()):
        me.color_attributes.remove(me.color_attributes[name])
    by = {g.index: g.name for g in o.vertex_groups if g.name in bones}
    for g in o.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    missing = []
    for v in me.vertices:
        weights = [
            (by[g.group], g.weight)
            for g in v.groups
            if g.group in by and g.weight > 1e-4
        ]
        if weights and o.name in [
            "GEO-body",
            "GEO-boots",
            "GEO-shirt",
            "GEO-pants",
            "GEO-corset",
            "GEO-gloves",
        ]:
            samples.append((ob.matrix_world @ v.co, weights))
        if not weights:
            missing.append(v.index)
    if missing:
        needs.append((o, ob, missing))
    bind(ob)
tree = kdtree.KDTree(len(samples))
for i, (v, w) in enumerate(samples):
    tree.insert(v, i)
tree.balance()
for o, ob, indices in needs:
    if o.parent_bone in bones:
        grp(ob, o.parent_bone).add(indices, 1, "REPLACE")
        continue
    for i in indices:
        _, near, _ = tree.find(ob.matrix_world @ ob.data.vertices[i].co)
        for n, w in samples[near][1]:
            grp(ob, n).add([i], w, "REPLACE")


def positions(me):
    a = np.empty((len(me.vertices), 3), dtype="f")
    me.vertices.foreach_get("co", a.ravel())
    return a


def strands(src):
    e = src.evaluated_get(dg)
    ps = e.particle_systems[0]
    main = src.name == grooms[0]
    total = len(ps.particles) + len(ps.child_particles)
    step = 1
    seg = 2**ps.settings.display_step
    ring = []
    faces = []
    colors = []
    for j in range(0, total, step):
        points = np.array(
            [
                ps.co_hair(e, particle_no=j, step=int(k))
                for k in np.linspace(0, seg, min(10, seg + 1))
            ]
        )
        # Blender returns the world origin past the actual end of each interpolated child strand.
        points = points[np.any(points != 0, axis=1)]
        if (
            len(points) < 2
            or np.max(np.linalg.norm(np.diff(points, axis=0), axis=1)) < 1e-6
        ):
            continue
        t = np.gradient(points, axis=0)
        t /= np.maximum(np.linalg.norm(t, axis=1)[:, None], 1e-9)
        u = np.cross(t, [0, 1, 0])
        bad = np.linalg.norm(u, axis=1) < 0.1
        u[bad] = np.cross(t[bad], [0, 0, 1])
        u /= np.maximum(np.linalg.norm(u, axis=1)[:, None], 1e-9)
        v = np.cross(t, u)
        start = len(ring)
        thick = 0.00036 if main else 0.00014 if "brows" in src.name else 0.00015
        for ix, center in enumerate(points):
            radius = thick * (1 - 0.92 * (ix / (len(points) - 1)) ** 1.4)
            for k in range(3):
                angle = k * math.tau / 3
                ring.append(
                    center
                    + radius * (u[ix] * math.cos(angle) + v[ix] * math.sin(angle))
                )
        for x in range(len(points) - 1):
            for k in range(3):
                a = start + x * 3
                faces.append((a + k, a + (k + 1) % 3, a + 3 + (k + 1) % 3, a + 3 + k))
                colors.append((j * 23 // step) % 4)
    return np.array(ring, dtype="f"), faces, colors


for n in grooms:
    o = bpy.data.objects[n]
    verts, faces, col = strands(o)
    print("GROOM", n, len(verts), flush=True)
    me = bpy.data.meshes.new(n)
    me.from_pydata(verts.tolist(), [], faces)
    me.update()
    palette = (
        [
            (0.165, 0.044, 0.021),
            (0.11, 0.027, 0.014),
            (0.245, 0.078, 0.039),
            (0.135, 0.035, 0.018),
        ]
        if n == grooms[0]
        else [
            (0.037, 0.020, 0.016),
            (0.049, 0.031, 0.023),
            (0.064, 0.038, 0.028),
            (0.036, 0.018, 0.013),
        ]
    )
    for i, color in enumerate(palette):
        mat = bpy.data.materials.new(n + str(i))
        mat.use_nodes = True
        bs = next(x for x in mat.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        bs.inputs["Base Color"].default_value = (*color, 1)
        bs.inputs["Roughness"].default_value = 0.64
        me.materials.append(mat)
    me.polygons.foreach_set("material_index", col)
    me.polygons.foreach_set("use_smooth", [True] * len(col))
    ob = bpy.data.objects.new(n.removeprefix("GEO-"), me)
    dst.collection.objects.link(ob)
    grp(ob, "DEF-neck.03").add(list(range(len(me.vertices))), 1, "REPLACE")
    bind(ob)
    copies[o] = ob


def reset():
    for side in ["L", "R"]:
        for label in ["eyelid_upper.", "eyelid_lower."]:
            rig.pose.bones[label + side].location.y = 0
    rig.pose.bones["jaw"].rotation_euler.x = 0


for source in [bpy.data.objects["GEO-body"], bpy.data.objects["GEO-body_mouth"]]:
    keys = source.data.shape_keys
    if keys and keys.animation_data:
        for curve in keys.animation_data.drivers:
            if "MOUTH-smile." in curve.data_path:
                curve.mute = True
for state in ["EyeBlink", "JawOpen", "MouthSmile"]:
    reset()
    if state == "EyeBlink":
        for side in ["L", "R"]:
            rig.pose.bones["eyelid_upper." + side].location.y = -0.0135
            rig.pose.bones["eyelid_lower." + side].location.y = 0.0045
    if state == "JawOpen":
        rig.pose.bones["jaw"].rotation_euler.x = math.radians(18)
    for source in [bpy.data.objects["GEO-body"], bpy.data.objects["GEO-body_mouth"]]:
        for side in ["L", "R"]:
            source.data.shape_keys.key_blocks["MOUTH-smile." + side].value = (
                0.8 if state == "MouthSmile" else 0
            )
    rig.update_tag()
    bpy.context.view_layer.update()
    for src, ob in copies.items():
        if src.name in ["GEO-emit_lash_top", "GEO-emit_lash_btm", "GEO-emit_brows"]:
            v, _, _ = strands(src)
        elif src.name in ["GEO-body", "GEO-body_mouth", "GEO-eyeballs"]:
            eo = src.evaluated_get(dg)
            m = eo.to_mesh()
            v = positions(m)
            eo.to_mesh_clear()
        else:
            continue
        base = positions(ob.data)
        if v.shape != base.shape:
            raise Exception((src.name, v.shape, base.shape))
        if np.linalg.norm(v - base, axis=1).max() > 0.00005:
            if not ob.data.shape_keys:
                ob.shape_key_add(name="Basis")
            ob.shape_key_add(name=state, from_mix=False).data.foreach_set(
                "co", v.ravel()
            )
reset()
bpy.context.window.scene = dst
for suf, d in [("L", 64), ("R", -64)]:
    b = actor.pose.bones["DEF-upper_arm." + suf + ".01"]
    r = b.bone.matrix_local.to_quaternion()
    b.rotation_quaternion = r.inverted() @ Quaternion((0, 1, 0), math.radians(d)) @ r
    for f in [1, 25]:
        b.keyframe_insert("rotation_quaternion", frame=f)
actor.animation_data.action.name = "Standing"
dst.frame_start = 1
dst.frame_end = 25
dst.frame_set(1)
file = p / "Sintel.glb"
bpy.ops.export_scene.gltf(
    filepath=str(file),
    use_active_scene=True,
    export_animations=True,
    export_animation_mode="ACTIVE_ACTIONS",
    export_force_sampling=False,
    export_morph_normal=False,
    export_vertex_color="NONE",
    export_cameras=False,
    export_lights=False,
)
raw = file.read_bytes()
sz = struct.unpack_from("<I", raw, 12)[0]
doc = json.loads(raw[20 : 20 + sz])
binary = raw[28 + sz :]
for m in doc["meshes"]:
    if "weights" in m:
        m["weights"] = [0] * len(m["weights"])
doc["animations"][0]["name"] = "Standing"
doc["asset"][
    "copyright"
] = "© Blender Foundation - www.sintel.org. Young Sintel from film production sintel.blend (sintel_backpack), original appearance and author facial shapes. Converted and groom adapted for Director Studio."
doc["asset"]["extras"] = {
    "source": "https://durian.blender.org/sharing/",
    "license": "CC BY 3.0 https://creativecommons.org/licenses/by/3.0/",
}
js = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
file.write_bytes(
    b"glTF"
    + struct.pack("<II", 2, 28 + len(js) + len(binary))
    + struct.pack("<II", len(js), 0x4E4F534A)
    + js
    + struct.pack("<II", len(binary), 0x004E4942)
    + binary
)
paths = {}


def visit(i, parent):
    n = doc["nodes"][i]
    p = "/".join(filter(None, [parent, n["name"]]))
    paths[n["name"]] = p
    for c in n.get("children", []):
        visit(c, p)


for i in doc["scenes"][doc["scene"]]["nodes"]:
    visit(i, "")
cfg = dict(
    name="Sintel · 旅行装",
    asset="castglb:" + hashlib.sha256(file.read_bytes()).hexdigest(),
    sourceName="sintel.blend",
    yaw=0,
    scale=1,
    idle="Standing",
    walk="Standing",
    run="Standing",
    joints=[dict(semantic=k, source=paths[n]) for k, n in roles.items() if n in paths],
    faces=[
        dict(semantic="blink", source="EyeBlink"),
        dict(semantic="mouth", source="JawOpen"),
        dict(semantic="smile", source="MouthSmile"),
    ],
)
(p / "Sintel.json").write_text(json.dumps(cfg, indent=2), encoding="utf8")
