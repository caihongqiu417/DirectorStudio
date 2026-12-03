"""从导入器读回 RGB 方向图、强度与弧度，再检查 UV1 的明确失败。"""
import argparse
import ctypes
import json
import struct
from copy import deepcopy
from pathlib import Path

from build_brooch import ROOT, PACKAGED

EXTENSION = "KHR_materials_anisotropy"


def unpack_scene(raw):
    size = struct.unpack_from("<I", raw, 12)[0]
    return json.loads(raw[20:20 + size]), raw[20 + size:]


def with_json(doc, binary):
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    return struct.pack("<4sII", b"glTF", 2, 20 + len(js) + len(binary)) + struct.pack("<I4s", len(js), b"JSON") + js + binary


def imported(dll, entry, raw, indices):
    handle = ctypes.c_void_p()
    source = ctypes.create_string_buffer(raw)
    open_model = getattr(dll, entry)
    open_model.restype = ctypes.c_char_p
    error = open_model(source, len(raw), ctypes.byref(handle))
    if error:
        return error.decode("utf8")
    try:
        result = []
        for i in indices:
            strength, angle, texture = ctypes.c_float(), ctypes.c_float(), ctypes.c_int()
            dll.GlbAnisotropy(handle, i, ctypes.byref(strength), ctypes.byref(angle), ctypes.byref(texture))
            result.append((strength.value, angle.value, texture.value))
        return result
    finally:
        dll.GlbClose(handle)


def expected(material):
    v = material.get("extensions", {}).get(EXTENSION, {})
    return v.get("anisotropyStrength", 0), v.get("anisotropyRotation", 0), v.get("anisotropyTexture", {}).get("index", -1)


def validate(dll, name, raw):
    doc, _ = unpack_scene(raw)
    refs = [expected(m) for m in doc["materials"]]
    for entry in ["GlbOpen", "GlbCastOpen"]:
        actual = imported(dll, entry, raw, range(len(refs)))
        if isinstance(actual, str):
            raise ValueError(actual)
        for i, (a, b) in enumerate(zip(refs, actual)):
            if a[2] != b[2] or abs(a[0] - b[0]) > 1e-5 or abs(a[1] - b[1]) > 1e-5:
                raise ValueError(f"{name} {entry} 材质 {i} 的源数据 {a} 与导入值 {b} 不符。")
        print(name, entry, actual)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--examples", type=Path, default=PACKAGED)
    parser.add_argument("--dll", type=Path, default=ROOT / "Assets/Plugins/x86_64/DirectorGlb.dll")
    parser.add_argument("--khronos", type=Path, help="可选，作者原版 AnisotropyRotationTest.glb 的本机位置")
    args = parser.parse_args()
    dll = ctypes.CDLL(str(args.dll.resolve()))
    scene = json.loads((args.examples / "BrushedCopper.director").read_text("utf-8-sig"))
    sha = scene["props"][0]["asset"].split(":")[1]
    raw = (args.examples / "Models" / (sha + ".glb")).read_bytes()
    validate(dll, "铜饰", raw)

    doc, binary = unpack_scene(raw)
    angled = deepcopy(doc)
    angled["materials"][0]["extensions"][EXTENSION]["anisotropyRotation"] = 1.234
    validate(dll, "角度", with_json(angled, binary))
    # 此导入器目前支持 UV0；同时锁住两个入口的失败提示，防止默读错方向图。
    uv1 = deepcopy(doc)
    uv1["materials"][0]["extensions"][EXTENSION]["anisotropyTexture"]["texCoord"] = 1
    for entry in ["GlbOpen", "GlbCastOpen"]:
        result = imported(dll, entry, with_json(uv1, binary), [0])
        if not isinstance(result, str) or "第一套 UV" not in result:
            raise ValueError(f"{entry} 的 UV1 结果与约定不符：{result}")
    if args.khronos:
        validate(dll, "Khronos", args.khronos.read_bytes())


if __name__ == "__main__":
    main()
