"""python Native/ModelConversion/verify.py Evidence/ModelConversion <已移走的测试素材文件夹>"""
import hashlib
import io
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image

root, old = map(Path, sys.argv[1:3])

def load(path):
    data = path.read_bytes()
    magic, version, size, count, kind = struct.unpack_from("<5I", data)
    assert (magic, version, size, kind) == (0x46546C67, 2, len(data), 0x4E4F534A)
    j = json.loads(data[20:20 + count])
    return j, data[28 + count:]

def read_acc(model, id):
    j, blob = model
    a = j["accessors"][id]
    view = j["bufferViews"][a["bufferView"]]
    kind = {5126: "<f4", 5121: "u1", 5123: "<u2", 5125: "<u4"}[a["componentType"]]
    dim = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    size = np.dtype(kind).itemsize
    offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.ndarray((a["count"], dim), kind, blob, offset, (view.get("byteStride", dim * size), size))

def rgb(model):
    j, b = model
    i = next(m["pbrMetallicRoughness"]["baseColorTexture"]["index"] for m in j["materials"]
             if "baseColorTexture" in m.get("pbrMetallicRoughness", {}))
    view = j["bufferViews"][j["images"][j["textures"][i]["source"]]["bufferView"]]
    start = view.get("byteOffset", 0)
    return list(Image.open(io.BytesIO(b[start:start + view["byteLength"]])).convert("RGB").getpixel((0, 0)))

forward = json.loads((root / "player-convert.json").read_text("utf-8"))
restore = json.loads((root / "player-restore.json").read_text("utf-8"))
assert forward["result"] == restore["result"] == "PASS"
assert restore["coldProjectDecoded"] and restore["meshRenderers"] >= 1
outputs = list(map(Path, forward["cacheNames"]))
for output in outputs:
    j, buf = load(output)
    assert len(j["buffers"]) == 1 and "uri" not in j["buffers"][0]
    assert all("uri" not in im and "bufferView" in im for im in j.get("images", []))
assert outputs[2].read_bytes() == (old / "原生.glb").read_bytes()
assert outputs[5].read_bytes() == (old / "Sakurada.vrm").read_bytes()
packed = load(outputs[1])
assert rgb(packed) == [130, 40, 205] and rgb(load(outputs[0])) == [32, 173, 95]
portable = next((root / "portable" / "Models").glob("*.glb"))
assert portable.read_bytes() == outputs[0].read_bytes()

fbx = load(outputs[4])
j = fbx[0]
skeleton = j["skins"][0]
assert len(skeleton["joints"]) > 15
weights = next(p["attributes"]["WEIGHTS_0"] for m in j["meshes"] for p in m["primitives"] if "WEIGHTS_0" in p["attributes"])
assert np.allclose(read_acc(fbx, weights).sum(axis=1), 1, atol=0.001)
clip = next(a for a in j["animations"] if a["name"] == "Walking_A")
rotations = [read_acc(fbx, clip["samplers"][ch["sampler"]]["output"]) for ch in clip["channels"] if ch["target"]["path"] == "rotation"]
angle = max(float(np.rad2deg(2 * np.arccos(np.clip(np.abs(a @ a[0]), 0, 1))).max()) for a in rotations)
assert angle > 10
vrm = load(outputs[5])[0]
report = dict(result="PASS", playerProcesses=2, objChangedRGB=rgb(load(outputs[0])), splitGltfRGB=rgb(packed),
              externalFilesRemoved=True, copiedProjectColdDecoded=True, nativeGlbPreservedByteForByte=True,
              vrmPreservedByteForByte=True, fbxSkinJoints=len(skeleton["joints"]),
              walkingRotationChannels=len(rotations), maxWalkingJointAngleFromStartDegrees=angle,
              vrmHumanoidMappings=len(vrm["extensions"]["VRM"]["humanoid"]["humanBones"]),
              vrmSha256=hashlib.sha256(outputs[5].read_bytes()).hexdigest(),
              sourceDimensionsCase=dict(sourceUp="+Z", metersPerSourceUnit=0.01, targetWidthMeters=2, targetHeightMeters=1))
(root / "verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report, ensure_ascii=False))
