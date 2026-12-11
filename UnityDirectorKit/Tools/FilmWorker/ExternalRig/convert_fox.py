"""Blender background conversion of the licensed Khronos Fox glTF sample for a separate test host."""
from pathlib import Path
import sys

import bpy

source, target = map(Path, sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
rig = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
tracks = rig.animation_data.nla_tracks
assert {t.name for t in tracks} == {"Survey", "Walk", "Run"}, [t.name for t in tracks]
rig.animation_data.action = None
for track in tracks:
    track.mute = False
image = next(image for image in bpy.data.images if image.packed_file)
(target.parent / "FoxColor.png").write_bytes(image.packed_file.data)
bpy.ops.export_scene.fbx(filepath=str(target), object_types={"ARMATURE", "MESH"},
    add_leaf_bones=False, bake_anim=True, bake_anim_use_all_actions=False,
    bake_anim_use_nla_strips=True, bake_anim_simplify_factor=0,
    path_mode="STRIP", axis_forward="-Z", axis_up="Y")
