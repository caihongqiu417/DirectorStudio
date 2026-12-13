"""Rebuild the sandbox's two skinned actors from the project's clothed FBX files.

Run with ordinary Python + Pillow. The Blender subprocess executes this same
file in background mode and returns an untextured GLB through a temp directory.
"""
import argparse
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

SANDBOX = Path(__file__).resolve().parents[1]
ACTORS = ("HarborPilot", "HarborScholar")
EXPRESSIONS = ("Fcl_MTH_Joy", "Fcl_BRW_Surprised", "Fcl_EYE_Close", "Fcl_MTH_A")


def export_meshes(cast, work):
    import bpy

    for name in ACTORS:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        scene.render.fps = 24
        bpy.ops.import_scene.fbx(filepath=str(cast / name / (name + ".fbx")),
                                 use_image_search=False, use_anim=True, anim_offset=0)
        # The original FBX has a single continuous timeline of eight actions.
        # Keep the idle for previews. Playback replaces this with the host's clips.
        scene.frame_start, scene.frame_end = 0, 48
        scene.frame_set(0)
        bpy.ops.export_scene.gltf(
            filepath=str(work / (name + ".glb")), export_format="GLB",
            export_yup=True, export_skins=True, export_morph=True,
            export_morph_normal=True, export_materials="VIEWPORT",
            export_animations=True, export_animation_mode="SCENE",
            export_frame_range=True, export_force_sampling=True,
            export_optimize_animation_size=True,
        )


def read_glb(path):
    data = path.read_bytes()
    magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
    assert (magic, version, size, kind) == (b"glTF", 2, len(data), b"JSON")
    end = 20 + length
    size, kind = struct.unpack_from("<I4s", data, end)
    assert kind == b"BIN\0" and len(data) == end + 8 + size
    return json.loads(data[20:end]), bytearray(data[end + 8:])


def serialize(doc, binary):
    binary.extend(bytes(-len(binary) % 4))
    doc["buffers"] = [{"byteLength": len(binary)}]
    data = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    data += b" " * (-len(data) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(data) + len(binary),
                         len(data), b"JSON")
    return header + data + struct.pack("<I4s", len(binary), b"BIN\0") + binary


def encode(path, masked, normal):
    from PIL import Image

    with Image.open(path) as image:
        # Preserve facial detail and the alpha edges of hair, brows and corneas.
        side = 2048 if masked or "_Skin_Base" in path.name else 1024
        if "_Teeth_" in path.name or "_Tongue_" in path.name:
            side = 512
        image.thumbnail((side, side), Image.Resampling.LANCZOS)
        result = io.BytesIO()
        if normal or masked:
            image.convert("RGBA" if masked else "RGB").save(result, "PNG")
            return "image/png", result.getvalue()
        image.convert("RGB").save(result, "JPEG", quality=95, subsampling=0)
        return "image/jpeg", result.getvalue()


def fit_undershirt(name, doc, binary):
    """Tuck the covered inner shoulder seam under each actor's outer garment.

    These are tailoring measurements on the two specific FBXs in bind space,
    in metres. Remove the small exposed shoulder ridge below the neckline too.
    Keep the outer profile, cuffs, face and original sleeve weights intact.
    """
    for layer in ("Body", "FaceBody"):
        fit_layer(name, doc, binary, layer)


def fit_layer(name, doc, binary, layer):
    inner = next(n for n in doc["nodes"] if n.get("name") == layer)
    primitive, = doc["meshes"][inner["mesh"]]["primitives"]
    position = doc["accessors"][primitive["attributes"]["POSITION"]]
    view = doc["bufferViews"][position["bufferView"]]
    assert position["componentType"] == 5126 and position["type"] == "VEC3"
    offset = view.get("byteOffset", 0) + position.get("byteOffset", 0)
    stride = view.get("byteStride", 12)
    coords = []

    def ease(a, b, x):
        t = max(0, min(1, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)

    for i in range(position["count"]):
        at = offset + i * stride
        x, y, z = struct.unpack_from("<3f", binary, at)
        side = abs(x)
        if layer == "FaceBody":
            base = 1.260 if name == "HarborScholar" else 1.385
            t = ease(.043, .069, side) * (1 - ease(.104, .140, side))
            t *= ease(base - .060, base - .013, y) * (1 - ease(base + .005, base + .030, y))
            y -= .016 * t
        elif name == "HarborScholar":
            # High-collared sleeveless jacket. Bring the hidden inner collar
            # and sleeve head down, easing off before the visible upper arm.
            t = ease(1.136, 1.222, y) * (1 - ease(.145, .215, side))
            y -= .042 * t
            z -= (z - .016) * (.15 * t)
        elif name == "HarborPilot":
            # The cape sits below the visible shirt collar and above the arm.
            t = ease(1.270, 1.365, y) * ease(.053, .104, side) * (1 - ease(.201, .266, side))
            y -= .032 * t
            z -= (z - .008) * (.08 * t)
        struct.pack_into("<3f", binary, at, x, y, z)
        coords.append(struct.unpack_from("<3f", binary, at))
    position["min"] = list(map(min, zip(*coords)))
    position["max"] = list(map(max, zip(*coords)))


def finish(name, source, intermediate, output):
    doc, binary = read_glb(intermediate)
    fit_undershirt(name, doc, binary)
    manifest = json.loads((source / "surfaces.json").read_text(encoding="utf8"))
    surfaces = {m["name"]: m for m in manifest["materials"]}
    doc["asset"]["copyright"] = (
        "DirectorStudio " + name + " | MakeHuman 1.3 system art CC0 1.0"
    )
    doc["images"], doc["textures"] = [], []
    cache = {}

    def texture(file, masked=False, normal=False):
        if file not in cache:
            mime, data = encode(source / file, masked, normal)
            binary.extend(bytes(-len(binary) % 4))
            doc["bufferViews"].append({"buffer": 0, "byteOffset": len(binary),
                                       "byteLength": len(data)})
            binary.extend(data)
            i = len(doc["images"])
            doc["images"].append({"name": Path(file).stem, "mimeType": mime,
                                  "bufferView": len(doc["bufferViews"]) - 1})
            doc["textures"].append({"source": i})
            cache[file] = i
        return {"index": cache[file]}

    # Unity stores the authored material properties separately, including
    # per-surface cutoffs. Use PBR core fields so no runtime plug-in is needed.
    for material in doc["materials"]:
        m = surfaces[material["name"]]
        masked = m["alpha"] == "MASK"
        material.clear()
        material.update(name=m["name"], doubleSided=m["doubleSided"],
                        alphaMode=m["alpha"], pbrMetallicRoughness={
                            "baseColorTexture": texture(m["texture"], masked),
                            "baseColorFactor": m["color"],
                            "metallicFactor": m["metallic"],
                            "roughnessFactor": m["roughness"],
                        })
        if masked:
            material["alphaCutoff"] = m["cutoff"]
        if m["normal"]:
            material["normalTexture"] = dict(texture(m["normal"], normal=True),
                                             scale=m["normalStrength"])

    joints = {doc["nodes"][i]["name"] for skin in doc["skins"] for i in skin["joints"]}
    assert {"root", "eye.L", "eye.R", "head", "foot.L", "foot.R"} <= joints
    for part in ("FaceBody", "Tongue", "Teeth", "Brows"):
        node = next(n for n in doc["nodes"] if n.get("name") == part)
        mesh = doc["meshes"][node["mesh"]]
        assert tuple(mesh["extras"]["targetNames"]) == EXPRESSIONS
        # FBX's full-strength shape references arrive as weights of 1. Without
        # this reset a host sees shut eyes and a fully open mouth before frame 0.
        mesh["weights"] = [0] * len(EXPRESSIONS)
    # Blender can also emit one all-zero weight take per facial mesh.
    # Excluding them keeps live speech and blinking independent from idle.
    idle, = [a for a in doc["animations"]
             if any(c["target"]["path"] == "rotation" for c in a["channels"])]
    idle["channels"] = [c for c in idle["channels"] if c["target"]["path"] != "weights"]
    doc["animations"] = [idle]
    idle["name"] = "Idle"
    duration = max(doc["accessors"][s["input"]]["max"][0] for s in idle["samplers"])
    assert abs(duration - 2) < .001, duration
    data = serialize(doc, binary)
    if len(data) > 30_000_000:
        raise ValueError(f"{name} exceeds 30 MB")
    output.mkdir(parents=True, exist_ok=True)
    target = output / (name + ".glb")
    tmp = target.with_suffix(".glb.tmp")
    tmp.write_bytes(data)
    tmp.replace(target)
    print(f"{name}: {len(data)} bytes, {len(joints)} joints, {len(cache)} images, "
          f"{len(doc['meshes'])} meshes, idle {duration:.2f} s")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--blender", default=os.getenv("BLENDER", "blender"))
    parser.add_argument("--cast", type=Path,
                        default=SANDBOX.parent / "Assets" / "Resources" / "Cast")
    parser.add_argument("--out", type=Path, default=SANDBOX / "app" / "humans")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="npc-humans-") as path:
        subprocess.run([args.blender, "-b", "--factory-startup", "--python-exit-code",
                        "1", "-P", str(Path(__file__).resolve()), "--",
                        str(args.cast.resolve()), path], check=True)
        for name in ACTORS:
            finish(name, args.cast / name, Path(path) / (name + ".glb"), args.out)


if __name__ == "__main__":
    if "--" in sys.argv:
        export_meshes(*map(Path, sys.argv[sys.argv.index("--") + 1:]))
    else:
        main()
