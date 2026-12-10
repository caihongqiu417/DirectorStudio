"""Run in Blender 5: blender -b -P prepare.py -- path/to/KayKit-archive.zip."""
import hashlib
import pathlib
import sys
import tempfile
import zipfile

import bpy


ROOT = pathlib.Path(__file__).resolve().parents[2]
TARGET = ROOT / "Packages/com.cinematic.director/Runtime/Resources/DirectorCast"
ARCHIVE_SHA256 = "e19176d799036452bc783c00dd1036e158c66c5a43b7285ccbfea3466d6f57bf"
CLIPS = {
    "Idle", "Walking_A", "Running_A", "1H_Melee_Attack_Chop",
    "1H_Melee_Attack_Slice_Horizontal", "Spellcast_Shoot", "Dodge_Backward",
    "Hit_A", "Hit_B", "Block", "Block_Hit"
}
ACCESSORIES = {
    "Knight": {"1H_Sword", "Badge_Shield", "Knight_Helmet", "Knight_Cape"},
    "Mage": {"1H_Wand", "Mage_Hat", "Mage_Cape"},
    "Rogue_Hooded": {"Knife", "Knife_Offhand", "Rogue_Cape"},
    "Barbarian": {"1H_Axe", "Barbarian_Round_Shield", "Barbarian_Hat", "Barbarian_Cape"},
}


def export_character(archive, character, accessories, work):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    source = next(name for name in archive.namelist() if name.endswith("/" + character + ".glb"))
    glb = work / (character + ".glb")
    glb.write_bytes(archive.read(source))
    bpy.ops.import_scene.gltf(filepath=str(glb))
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")

    # Keep the original deformation and the selected attachments; each GLB ships with several mutually exclusive props.
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH" and not any(mod.type == "ARMATURE" for mod in obj.modifiers):
            if obj.name not in accessories:
                bpy.data.objects.remove(obj, do_unlink=True)

    anim = rig.animation_data
    anim.action = None
    for track in list(anim.nla_tracks):
        if track.name not in CLIPS:
            anim.nla_tracks.remove(track)
        else:
            track.mute = False
    present = {track.name for track in anim.nla_tracks}
    if present != CLIPS:
        raise ValueError(f"{character}: missing actions {CLIPS - present}")

    texture = next(img for img in bpy.data.images if img.packed_file)
    (TARGET / (character + "Color.png")).write_bytes(texture.packed_file.data)
    bpy.ops.export_scene.fbx(
        filepath=str(TARGET / (character + ".fbx")),
        object_types={"ARMATURE", "MESH"}, add_leaf_bones=False,
        bake_anim=True, bake_anim_use_all_actions=False, bake_anim_use_nla_strips=True,
        bake_anim_simplify_factor=0.25, path_mode="STRIP",
        axis_forward="-Z", axis_up="Y",
    )


archive_path = pathlib.Path(sys.argv[sys.argv.index("--") + 1])
if hashlib.sha256(archive_path.read_bytes()).hexdigest() != ARCHIVE_SHA256:
    raise ValueError("Archive differs from the reviewed source. See ASSETS.md.")
TARGET.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(archive_path) as archive, tempfile.TemporaryDirectory() as work:
    for character, accessories in ACCESSORIES.items():
        export_character(archive, character, accessories, pathlib.Path(work))
