"""Build the redistributable local catalog. Inputs are verified by fetch.py.
Requires Pillow. The project never relies on a CDN at runtime.
"""
import hashlib
import io
import json
from pathlib import Path
import struct
from urllib.parse import unquote

from PIL import Image, ImageOps
from fetch import CACHE, RECIPES, ROOT

OUT = ROOT / "data"
LIMITS = {"lilac": 512, "fern": 512, "weed": 512, "flower": 512, "shrub": 512,
          "rocks": 1024, "cliff": 1024, "boat": 1024, "boulder": 1024, "statue": 1024,
          "screen": 1024, "lantern": 768, "desk": 768, "rack": 768, "skiff": 1024}

def encode(image, limit, quality=90):
    image.thumbnail((limit, limit), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    if "A" in image.mode and image.getchannel('A').getextrema()[0] < 255:
        image.save(buf, 'PNG', optimize=True)
        return buf.getvalue(), 'image/png'
    image.convert('RGB').save(buf, "JPEG", quality=quality, subsampling=0)
    return buf.getvalue(), 'image/jpeg'

def pad(data, char=b'\x00'):
    return data + char * (-len(data) % 4)

def chunk(tag, data):
    return struct.pack('<I4s', len(data), tag) + data

def glb(files, limit):
    doc = json.loads(files["model.gltf"].read_bytes())
    if len(doc['buffers']) != 1:
        raise ValueError("A single external geometry buffer is required")
    binary = pad(files[unquote(doc['buffers'][0].pop("uri"))].read_bytes())
    for tex in doc.get("images", []):
        path = unquote(tex.pop("uri"))
        data, tex["mimeType"] = encode(Image.open(files[path]), limit)
        tex["bufferView"] = len(doc["bufferViews"])
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(binary), byteLength=len(data)))
        binary += pad(data)
    doc['buffers'][0]['byteLength'] = len(binary)
    content = chunk(b'JSON', pad(json.dumps(doc,separators=(',',':')).encode(), b' ')) + chunk(b'BIN\x00', binary)
    return struct.pack('<4sII', b'glTF', 2, 12+len(content)) + content

def build(group, key, source):
    folder = CACHE / "raw" / group / key
    info = json.loads((folder / "index.json").read_bytes())
    files = {k:folder/v['file'] for k,v in info.items()}
    target = OUT / group
    target.mkdir(parents=True, exist_ok=True)
    results = {}
    def save(name, data):
        (target/name).write_bytes(data)
        results[group+"/"+name] = hashlib.sha256(data).hexdigest()
    if group == "skies":
        save(key+".hdr", files["sky"].read_bytes())
    elif group == "textures":
        base = Image.open(files["base"]).convert('RGB')
        normal = Image.open(files["normal"]).convert('RGB')
        dims = normal.size
        rough = ImageOps.grayscale(Image.open(files['rough'])).resize(dims)
        ao = ImageOps.grayscale(Image.open(files['ao'])).resize(dims) if 'ao' in files else Image.new("L",dims,255)
        # glTF packs occlusion in red and roughness in green. Metallicity is a
        # material property of this small catalog, so the blue channel stays white.
        orm = Image.merge('RGB',(ao, rough, Image.new('L',dims,255)))
        save(key+".jpg", encode(base,1024,92)[0])
        save(key+"-n.jpg", encode(normal,1024,91)[0])
        save(key+"-orm.jpg", encode(orm,768,88)[0])
    else:
        save(key+".glb", glb(files,LIMITS.get(key,640)))
    return results

if __name__ == "__main__":
    sources = []
    failed = []
    for group,recipes in RECIPES.items():
        catalog = json.loads((CACHE / "catalog" / (('hdris' if group=='skies' else group)+'.json')).read_bytes())
        for key,source in recipes.items():
            try:
                results = build(group,key,source)
                meta = catalog[source]
                sources.append(dict(id=key,kind=group,name=meta['name'],source="https://polyhaven.com/a/"+source,
                                    license="CC0-1.0",authors=list(meta["authors"]),sha256=results))
            except Exception as e:
                print("FAILED", group,key,e)
                failed.append(key)
    if failed:
        raise SystemExit("Incomplete content: "+str(failed))
    (OUT / "credits.json").write_text(json.dumps(sources,indent=2,ensure_ascii=False)+"\n",encoding="utf8")
    print(len(sources), "sources,",round(sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file())/1e6, 2),"MB")
