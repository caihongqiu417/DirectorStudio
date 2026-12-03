"""生成包内原创铜饰 GLB、双镜头工程，以及可选的实拍缩略图。详见 使用说明.txt。"""
import argparse
import hashlib
import io
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
PACKAGED = ROOT / "Assets/StreamingAssets/Examples"


def make_model():
    payload = bytearray()
    views, accessors = [], []

    def append(data):
        payload.extend(bytes(-len(payload) % 4))
        start = len(payload)
        payload.extend(data)
        views.append(dict(buffer=0, byteOffset=start, byteLength=len(data)))
        return len(views) - 1

    def attribute(data, shape, component=5126, position=False):
        array = np.asarray(data, dtype="<f4" if component == 5126 else "<u2")
        entry = dict(bufferView=append(array.tobytes()), componentType=component,
                     count=len(array), type=shape)
        if position:
            entry.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        accessors.append(entry)
        return len(accessors) - 1

    # 宽、高、厚度按米建模。沿经线排布原始切线，保留 glTF 的镜像手性。
    positions, normals, tangents, uvs, indices = [], [], [], [], []
    columns, rows = 72, 48
    radii = np.array([.48, .48, .33])
    for j in range(rows + 1):
        latitude = (.5 - j / rows) * math.pi
        for i in range(columns + 1):
            angle = i / columns * math.tau
            point = np.array([math.cos(latitude) * math.sin(angle), math.sin(latitude),
                              math.cos(latitude) * math.cos(angle)])
            positions.append(point * radii)
            normal = point / radii
            normals.append(normal / np.linalg.norm(normal))
            tangents.append([math.cos(angle), 0, -math.sin(angle), -1])
            uvs.append([i / columns, j / rows])
    for j in range(rows):
        for i in range(columns):
            a = j * (columns + 1) + i
            b, c = a + 1, a + columns + 1
            if j:
                indices.extend([a, c, b])
            if j + 1 < rows:
                indices.extend([b, c, c + 1])

    attrs = dict(POSITION=attribute(positions, "VEC3", position=True),
                 NORMAL=attribute(normals, "VEC3"), TANGENT=attribute(tangents, "VEC4"),
                 TEXCOORD_0=attribute(uvs, "VEC2"))
    pieces = [dict(attributes=attrs, indices=attribute(indices, "SCALAR", 5123), material=0)]
    # 背面的两段方向图分别旋转 RG 或降低 B。正面保持同方向，便于对照 0° 和 90°。
    pixels = np.zeros((32, 128, 3), np.uint8)
    pixels[:] = [255, 128, 255]
    pixels[:, 50:78] = [128, 255, 255]
    pixels[:, 78:95, 2] = 0
    png = io.BytesIO()
    Image.fromarray(pixels).save(png, format="PNG")
    image_view = append(png.getvalue())

    def ring(radius, tube, center, steps):
        positions, normals, indices = [], [], []
        for i in range(steps + 1):
            angle = 2 * math.pi * i / steps
            radial = np.array([math.cos(angle), math.sin(angle), 0])
            for j in range(13):
                section = 2 * math.pi * j / 12
                normal = radial * math.cos(section) + np.array([0, 0, math.sin(section)])
                positions.append(np.asarray(center) + radius * radial + tube * normal)
                normals.append(normal)
        for i in range(steps):
            for j in range(12):
                a = i * 13 + j
                b = a + 13
                indices.extend([a, b, a + 1, b, b + 1, a + 1])
        pieces.append(dict(attributes=dict(POSITION=attribute(positions, "VEC3", position=True),
                                           NORMAL=attribute(normals, "VEC3")),
                           indices=attribute(indices, "SCALAR", 5123), material=1))

    # 包边和顶部吊环共用独立抛光金属槽，方向图只作用于铜芯。
    ring(.451, .020, (0, 0, .113), 112)
    ring(.465, .009, (0, 0, .080), 112)
    ring(.054, .012, (0, .501, .015), 48)
    extension = {"KHR_materials_anisotropy": dict(anisotropyStrength=.88, anisotropyRotation=0,
                                                  anisotropyTexture=dict(index=0))}
    center = dict(name="BrushedCopper", pbrMetallicRoughness=dict(baseColorFactor=[.65, .25, .10, 1],
                  metallicFactor=.93, roughnessFactor=.28), extensions=extension)
    rim = dict(name="PolishedRim", pbrMetallicRoughness=dict(baseColorFactor=[.77, .44, .17, 1],
               metallicFactor=.91, roughnessFactor=.24))
    model = dict(asset=dict(version="2.0", generator="DirectorStudio original swatch"),
                 extensionsUsed=list(extension), extensionsRequired=list(extension), scene=0,
                 scenes=[dict(nodes=[0])], nodes=[dict(mesh=0, name="CopperBrooch")],
                 meshes=[dict(primitives=pieces)], materials=[center, rim], textures=[dict(source=0)],
                 images=[dict(bufferView=image_view, mimeType="image/png")],
                 buffers=[dict(byteLength=len(payload))], bufferViews=views, accessors=accessors)
    metadata = json.dumps(model, separators=(",", ":")).encode()
    metadata += b" " * (-len(metadata) % 4)
    payload.extend(bytes(-len(payload) % 4))
    header = struct.pack("<4sII", b"glTF", 2, 28 + len(metadata) + len(payload))
    return header + struct.pack("<I4s", len(metadata), b"JSON") + metadata + struct.pack("<I4s", len(payload), b"BIN\0") + payload


def make_scene(asset):
    def xyz(x, y, z):
        return dict(x=x, y=y, z=z)

    def shot(name, label, frame, camera, aim, focal, focus):
        key = dict(frame=frame, position=xyz(*camera), aim=xyz(*aim), focal=focal,
                   focus=focus, aperture=22, targetOffset=xyz(0, 0, 0))
        return dict(id=name, name=label, start=frame, target="", keys=[key])

    def prop(name, label, x, finishes):
        return dict(id=name, name=label, asset=asset, position=xyz(x, 1.31, 0), scale=xyz(1, 1, 1),
                    rotation=xyz(0, 0, 0), finishes=finishes)

    def tint(r, g, b):
        return dict(r=r, g=g, b=b, a=1)

    # 场次覆盖使用 Unity 的 sRGB Inspector 色值。GLB 内保存线性 RGB。
    def srgb(value):
        return value ** (1 / 2.4) * 1.055 - .055

    finish = dict(slot="0 · BrushedCopper", tint=tint(*map(srgb, [.65, .25, .1])),
                  roughness=.28, metallic=.93, keepPattern=True, fiberOverride=True,
                  fiberStrength=.88, fiberDegrees=90)
    return dict(version=1, title="拉丝铜饰 · 高光方向", duration=48, fps=24, rayBounces=4,
                pictureSamples=128, canvasWidth=1080, canvasHeight=600, textureDetail=1024,
                importedCast=[], actors=[], dialogue=[],
                props=[prop("horizontal", "横纹铜饰", .58, []), prop("vertical", "竖纹铜饰", -.58, [finish])],
                stage=dict(set="Studio", weather="Clear", hour=14, intensity=0, rain=0, seed=0),
                look=dict(name="原色", airDensity=0, environmentEV=-1.3, nodes=[]),
                lamps=[dict(id="key", name="铜饰主光", position=xyz(.01, 1.66, 1.70),
                            color=tint(1, .95, .87), intensity=1.05, radius=.065,
                            previewPowerScale=2, range=10, enabled=True),
                       dict(id="rim", name="镶边侧光", position=xyz(1.7, 1.72, .85),
                            color=tint(.80, .85, 1), intensity=.20, radius=.24,
                            previewPowerScale=.5, range=8, enabled=True)],
                shots=[shot("pair", "两枚铜饰 · 同灯正面", 0, (0, 1.34, 3.25), (0, 1.31, 0), 50, 3.05),
                       shot("detail", "竖纹铜饰 · 靠近", 24, (-.61, 1.38, 2.12), (-.58, 1.31, 0), 53, 1.90)],
                movieSamples=48)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="输出到 Examples 结构，创建 Models/ 与可选 Previews/")
    parser.add_argument("--preview-from", type=Path, help="用正式 Player 的第 0 帧 900×500 PNG 制作 360×200 JPEG")
    parser.add_argument("--compare", type=Path, metavar="EXAMPLES", help="逐项与已入包的同一示例比较")
    args = parser.parse_args()
    models = args.output / "Models"
    models.mkdir(parents=True, exist_ok=True)
    blob = make_model()
    digest = hashlib.sha256(blob).hexdigest()
    model = models / (digest + ".glb")
    model.write_bytes(blob)
    doc = args.output / "BrushedCopper.director"
    scene = make_scene("glb:" + digest)
    doc.write_bytes(json.dumps(scene, ensure_ascii=False, indent=2).replace("\n", "\r\n").encode("utf8"))
    generated = [model]
    if args.preview_from:
        previews = args.output / "Previews"
        previews.mkdir(exist_ok=True)
        image = previews / "BrushedCopper.jpg"
        with Image.open(args.preview_from) as source:
            if source.size != (900, 500):
                raise ValueError("示例预览的源画幅应为 900×500。")
            source.convert("RGB").resize((360, 200), Image.Resampling.LANCZOS).save(image, quality=94, subsampling=0)
        generated.append(image)
    if args.compare:
        expected = json.loads((args.compare / doc.name).read_text("utf-8-sig"))
        if scene != expected:
            raise ValueError("新生成的工程与包内工程字段不同。")
        for path in generated:
            target = args.compare / path.relative_to(args.output)
            if path.read_bytes() != target.read_bytes():
                raise ValueError("内容与包内资产不同：" + str(target))
    print(doc.name, model.name, len(blob), "bytes")


if __name__ == "__main__":
    main()
