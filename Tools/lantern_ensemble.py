"""原创纸灯源模型与片场母件。只运行标准 GLB 的生成，不需要 DCC 或外部贴图。"""
import hashlib
import io
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ROOT / "Assets/StreamingAssets/Examples"


def paper():
    width, height = 1024, 512
    u, v = np.meshgrid(np.arange(width) / width, np.arange(height) / height)
    rng = np.random.default_rng(491)
    fibre = rng.normal(0, 0.023, (height, width))
    folds = np.abs(np.sin(u * 24 * np.pi)) ** 0.34
    light = np.exp(-(((v - 0.65) / 0.34) ** 2))
    uneven = 0.03 * np.sin(13 * u + 15 * v) + 0.025 * np.sin(41 * v - 29 * u)
    rgb = np.stack([218 + 26 * light, 74 + 105 * light, 37 + 52 * light], axis=-1)
    rgb *= (0.70 + 0.30 * folds + fibre + uneven)[:, :, None]
    img = Image.fromarray(np.uint8(np.clip(rgb, 0, 255)))
    draw = ImageDraw.Draw(img)
    # 回纹、层山、星点以连续线条绕灯身重复，接缝两边有相同图案。
    for v0 in (47, 52, 436, 443):
        draw.line((0, v0, width, v0), fill=(130, 63, 32), width=2)
    for x in range(-128, width, 128):
        for y, color in ((365, (161, 75, 44)), (382, (128, 60, 40))):
            wave = [(x + j, y + round(14 * math.cos(j * math.tau / 128) +
                                        4 * math.cos(j * math.tau / 32))) for j in range(129)]
            draw.line(wave, fill=color, width=3)
        for j in range(10):
            px = x + (j * 47) % 128
            py = 88 + (j * 73) % 170
            draw.ellipse((px, py, px+2, py+2), fill=(249, 202, 128))
        for j in range(0, 128, 16):
            draw.line([(x+j, 57), (x+j, 66), (x+j+8, 66), (x+j+8, 61), (x+j+15, 61)], fill=(144, 75, 40), width=2)
    out = io.BytesIO()
    img.save(out, "PNG", optimize=True)
    return out.getvalue()


def model():
    blob = bytearray()
    views, accessors, parts = [], [], []

    def view(data):
        blob.extend(bytes((-len(blob)) % 4))
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(data)))
        blob.extend(data)
        return len(views)-1

    def accessor(data, dtype, gltype, shape, bounds=False):
        arr = np.asarray(data, dtype=dtype)
        item = dict(bufferView=view(arr.tobytes()), componentType=gltype, count=len(arr), type=shape)
        if bounds:
            item.update(min=arr.min(axis=0).tolist(), max=arr.max(axis=0).tolist())
        accessors.append(item)
        return len(accessors)-1

    def lathe(rows, material, ribs=0):
        segments = 96
        vertices, uv, indices = [], [], []
        for i, (y, radius) in enumerate(rows):
            for j in range(segments + 1):
                angle = j * math.tau / segments
                r = radius * (1 - ribs * math.cos(12 * angle))
                vertices.append((r * math.cos(angle), y, r * math.sin(angle)))
                uv.append((j / segments, 1 - i / (len(rows)-1)))
            if i:
                for j in range(segments):
                    a = (i-1)*(segments+1)+j
                    b = a + segments+1
                    indices.extend((a,b,b+1,a,b+1,a+1))
        parts.append(dict(attributes=dict(POSITION=accessor(vertices,"<f4",5126,"VEC3",True),
                                          TEXCOORD_0=accessor(uv,"<f4",5126,"VEC2")),
                          indices=accessor(indices,"<u2",5123,"SCALAR"), material=material))

    body = []
    for t in np.linspace(0, 1, 33):
        radius = 0.137 + 0.157*math.sin(math.pi*t)**0.75 + 0.009*t
        body.append((0.16+0.65*t, radius))
    lathe(body, 0, 0.024)
    for mid, radius in ((0.15, 0.139), (0.815, 0.148)):
        lathe([(mid-.019,.002),(mid-.018,radius*.90),(mid-.012,radius*1.01),
               (mid-.008,radius),(mid+.004,radius*1.035),(mid+.011,radius),
               (mid+.015,radius*.92),(mid+.015,.002)], 1)
    # 珠饰与纸穗从下箍垂下，近景可看清轮廓。
    lathe([(0.072,.003),(0.085,.018),(0.107,.026),(0.121,.016),(0.145,.004)], 1)
    lathe([(-0.043,.014),(-.038,.032),(.011,.026),(.052,.016),(.078,.005)], 2, .045)
    image_view = view(paper())
    materials = [
        dict(name="金星山纹绢纸", doubleSided=True,
             pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicFactor=0.0, roughnessFactor=.85),
             emissiveTexture=dict(index=0), emissiveFactor=[.95,.78,.58]),
        dict(name="竹箍与金珠", pbrMetallicRoughness=dict(baseColorFactor=[.35,.16,.051,1],metallicFactor=.57,roughnessFactor=.3)),
        dict(name="朱砂纸穗", pbrMetallicRoughness=dict(baseColorFactor=[.48,.036,.012,1],metallicFactor=.05,roughnessFactor=.84)),
    ]
    gltf = dict(asset=dict(version="2.0",generator="DirectorStudio / original paper lantern",
                           extras=dict(source="DirectorStudio / Tools/lantern_ensemble.py")),
                scene=0,scenes=[dict(nodes=[0])],nodes=[dict(mesh=0,name="星纹纸灯")],
                meshes=[dict(primitives=parts)],materials=materials,
                textures=[dict(source=0)],images=[dict(bufferView=image_view,mimeType="image/png")],
                buffers=[dict(byteLength=len(blob))],bufferViews=views,accessors=accessors)
    meta = json.dumps(gltf,ensure_ascii=False,separators=(",",":")).encode("utf8")
    meta += b" " * (-len(meta)%4)
    blob.extend(bytes((-len(blob))%4))
    return (struct.pack("<4sII", b"glTF",2,28+len(meta)+len(blob))+
            struct.pack("<I4s",len(meta),b"JSON")+meta+struct.pack("<I4s",len(blob),b"BIN\0")+blob)


def vector(x, y, z):
    return dict(x=x, y=y, z=z)


def main():
    data = model()
    digest = hashlib.sha256(data).hexdigest()
    (EXAMPLES/"Models"/(digest+".glb")).write_bytes(data)
    base = vector(-3.6,.10,12.0)
    prop = dict(id="lantern", name="星纹纸灯", asset="glb:"+digest, position=base, rotation=vector(0,-12,0),scale=vector(1,1,1))
    prop["motion"] = [
        dict(frame=0,position=base,rotation=prop["rotation"],scale=prop["scale"],curve="Bezier",outHandle=vector(-.09,.18,.12)),
        dict(frame=48,position=vector(-3.28,2.35,12.42),rotation=vector(5,57,-4),scale=prop["scale"],inHandle=vector(-.22,-.54,.08),curve="Smooth")]
    key = dict(frame=0,position=vector(1.5,1.45,17.4),aim=vector(-2.0,1.62,12.1),focal=38,focus=6.35,aperture=7.1,ease=True)
    story = dict(version=1,title="海上纸灯",duration=85,fps=24,canvasWidth=1280,canvasHeight=720,
                 pictureSamples=96,movieSamples=40,rayBounces=5,shutterAngle=120,
                 stage=dict(set="Harbor",seed=17,hour=19,weather="Dusk",intensity=.88,wind=.22),
                 look=dict(name="蓝调时刻",atmosphere=.35,airDensity=.016,environmentEV=.23,protectSkin=0,
                           airTint=dict(r=.38,g=.49,b=.61,a=1),nodes=[dict(kind="Saturation",amount=-.12,enabled=True)]),
                 shots=[dict(id="bay",name="隔水望灯",start=0,keys=[key])],
                 props=[prop],actors=[],dialogue=[],stageCues=[],lamps=[],
                 publication=dict(description="选中第一盏灯，在成组排演中试改间隔和延迟，再逐件改动作。"))
    (EXAMPLES/"LanternEnsemble.director").write_text(json.dumps(story,ensure_ascii=False,indent=2),"utf8")
    print(digest, len(data))


if __name__ == "__main__":
    main()
