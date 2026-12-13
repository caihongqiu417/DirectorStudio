"""Repack the original CC0 GLBs without handheld props or unused takes.

Usage: python motion/pack_actors.py path/to/adventurers.zip
Only the Python standard library is required. See public/actors/README.md.
"""

import hashlib
import json
from pathlib import Path
import struct
import sys
import zipfile

ORIGINAL = "e19176d799036452bc783c00dd1036e158c66c5a43b7285ccbfea3466d6f57bf"
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "actors"
CLIPS = {
    "Idle", "Spellcast_Long", "Spellcast_Shoot", "Spellcast_Raise",
    "1H_Melee_Attack_Slice_Horizontal", "Jump_Full_Short",
    "Running_A", "Walking_A", "Hit_B",
}


def repack(data: bytes) -> bytes:
    length, = struct.unpack_from("<I", data, 12)
    doc = json.loads(data[20:20 + length])
    raw = memoryview(data)[28 + length:]
    doc["asset"]["copyright"] = "Kay Lousberg, KayKit Adventurers 1.0, CC0"

    # Drop optional book, staff, etc. Preserve clothing and all skin joints.
    nodes = doc["nodes"]
    exclude = {i for n in nodes if n["name"].startswith("handslot.")
               for i in n.pop("children", [])}
    indices = [i for i in range(len(nodes)) if i not in exclude]
    doc["nodes"] = [nodes[i] for i in indices]
    for n in doc["nodes"]:
        n["name"] = n["name"].replace(".", "_")
        if "children" in n:
            n["children"] = [indices.index(i) for i in n["children"]]
    for s in doc["scenes"]:
        s["nodes"] = [indices.index(i) for i in s["nodes"]]

    # Copy only referenced binary ranges. Do not rebake animation keys.
    blob = bytearray()
    views = doc["bufferViews"]
    attrs = doc["accessors"]
    meshes = doc["meshes"]
    doc["bufferViews"], doc["accessors"], doc["meshes"] = [], [], []
    view_ids, attr_ids = {}, {}

    def view(i):
        if i not in view_ids:
            v = views[i]
            offset = v.get("byteOffset", 0)
            view_ids[i] = len(doc["bufferViews"])
            doc["bufferViews"].append(dict(v, byteOffset=len(blob)))
            blob.extend(raw[offset:offset + v["byteLength"]])
            blob.extend(bytes(-len(blob) % 4))
        return view_ids[i]

    def attr(i):
        if i not in attr_ids:
            a = attrs[i]
            attr_ids[i] = len(doc["accessors"])
            doc["accessors"].append(dict(a, bufferView=view(a["bufferView"])))
        return attr_ids[i]

    for img in doc["images"]:
        img["bufferView"] = view(img["bufferView"])
    for n in doc["nodes"]:
        if "mesh" in n:
            mesh = meshes[n["mesh"]]
            n["mesh"] = len(doc["meshes"])
            doc["meshes"].append(mesh)
            for p in mesh["primitives"]:
                p["indices"] = attr(p["indices"])
                p["attributes"] = {k: attr(v) for k, v in p["attributes"].items()}
    for s in doc["skins"]:
        s["joints"] = [indices.index(i) for i in s["joints"]]
        if "skeleton" in s:
            s["skeleton"] = indices.index(s["skeleton"])
        s["inverseBindMatrices"] = attr(s["inverseBindMatrices"])
    doc["animations"] = [c for c in doc["animations"] if c["name"] in CLIPS]
    assert len(doc["animations"]) == len(CLIPS)
    for c in doc["animations"]:
        samplers = c["samplers"]
        c["samplers"] = []
        # The export's final 18 joints were IK controllers for the animator.
        # Their solved transforms are already baked into the deforming joints.
        c["channels"] = [ch for ch in c["channels"]
                         if indices.index(ch["target"]["node"]) in doc["skins"][0]["joints"][:23]]
        for ch in c["channels"]:
            dest = ch["target"]
            dest["node"] = indices.index(dest["node"])
            s = samplers[ch["sampler"]]
            ch["sampler"] = len(c["samplers"])
            c["samplers"].append(dict(s, input=attr(s["input"]), output=attr(s["output"])))

    doc["buffers"] = [{"byteLength": len(blob)}]
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, len(header) + len(blob) + 28,
                        len(header), b"JSON") + header +
            struct.pack("<I4s", len(blob), b"BIN\0") + blob)


if __name__ == "__main__":
    archive = Path(sys.argv[1])
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ORIGINAL:
        raise ValueError("Unexpected archive. See public/actors/README.md")
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with zipfile.ZipFile(archive) as source:
        root = source.namelist()[0] + "addons/kaykit_character_pack_adventures/"
        for dest, name in [("mage", "Mage"), ("knight", "Knight"), ("rogue", "Rogue_Hooded")]:
            packed = repack(source.read(root + "Characters/gltf/" + name + ".glb"))
            (OUTPUT / (dest + ".glb")).write_bytes(packed)
            print(dest, len(packed), hashlib.sha256(packed).hexdigest())
        (OUTPUT / "LICENSE.txt").write_bytes(source.read(root + "LICENSE.txt"))
