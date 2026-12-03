"""Retain the source face shapes and color maps. Inputs are VRM 0.x GLB containers."""
import json, struct, pathlib, sys, io, hashlib
from PIL import Image

name=sys.argv[1]
root=pathlib.Path(__file__).parent
out=root/name
out.mkdir(exist_ok=True)
blob=(root/(name+'.glb')).read_bytes()
length=struct.unpack_from('<I',blob,12)[0]
data=json.loads(blob[20:20+length])
binary=blob[28+length:]
for mesh in data['meshes']:
    names=mesh['primitives'][0].get('extras',{}).get('targetNames')
    if names:
        # Standard glTF importers read targetNames at mesh level. VRM 0.x stores them per primitive.
        mesh.setdefault('extras',{})['targetNames']=[n[n.rfind('Fcl_'):] if 'Fcl_' in n else n for n in names]
def save_map(texture,prefix):
    index=data['textures'][texture['index']]['source']
    fname=prefix+str(index)+'.png'
    dest=out/fname
    if not dest.exists():
        image=data['images'][index]
        view=data['bufferViews'][image['bufferView']]
        s=view.get('byteOffset',0)
        img=Image.open(io.BytesIO(binary[s:s+view['byteLength']])).convert('RGBA')
        img.save(dest)
    return fname
manifest=[]
for i,m in enumerate(data['materials']):
    pbr=m.get('pbrMetallicRoughness',{})
    row={'name':m['name'],'texture':'','alpha':m.get('alphaMode','OPAQUE'),
         'doubleSided':m.get('doubleSided',False),'cutoff':m.get('alphaCutoff',0.5),
         'color':pbr.get('baseColorFactor',[1,1,1,1])}
    if 'baseColorTexture' in pbr: row['texture']=save_map(pbr['baseColorTexture'],'Base')
    row['normal']=save_map(m['normalTexture'],'Normal') if 'normalTexture' in m else ''
    row['normalStrength']=m.get('normalTexture',{}).get('scale',1)
    row['metallic']=pbr.get('metallicFactor',0);row['roughness']=pbr.get('roughnessFactor',1)
    manifest.append(row)
v=data['extensions']['VRM']
# 保留原作者按四个方向给眼骨使用的角度曲线。
if 'firstPerson' in v:
    gaze={k:p for k,p in v['firstPerson'].items() if k.startswith('lookAt')}
    (out/'EyeLook.json').write_text(json.dumps(gaze,indent=2),encoding='utf8')
slots={e['bone']:data['nodes'][e['node']]['name'] for e in v['humanoid']['humanBones']}
(out/'surfaces.json').write_text(json.dumps({'materials':manifest,'head':slots['head'],
    'leftEye':slots.get('leftEye',''),'rightEye':slots.get('rightEye','')}),encoding='utf-8')
(out/'bones.json').write_text(json.dumps(slots),encoding='utf-8')
js=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
js+=b' '*(-len(js)%4)
payload=struct.pack('<4sII',b'glTF',2,28+len(js)+len(binary))+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(binary),b'BIN\0')+binary
(root/(name+'.standard.glb')).write_bytes(payload)
print(name,len(slots),'mapped humanoid bones',len(manifest),'materials',hashlib.sha256(blob).hexdigest())
