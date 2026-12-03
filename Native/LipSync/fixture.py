"""自产四顶点形态测试模型，生成 ARKit 命名、手工通道与单开口对照。"""
import json,struct,pathlib
p=pathlib.Path("Evidence/LipSync")
for name,names in [("自定义面部",["jawOpen","mouthFunnel","mouthPucker","mouthStretchLeft","mouthStretchRight","MyLipFold","eyeBlinkLeft"]),("单张口",["jawOpen"])]:
    doc={"asset":{"version":"2.0","generator":"DirectorStudio QA"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"name":"LipRig","mesh":0}],"bufferViews":[],"accessors":[]}; buf=bytearray()
    def attr(flat,mn,mx):
        i=len(doc["bufferViews"]);doc["bufferViews"].append({"buffer":0,"byteOffset":len(buf),"byteLength":len(flat)*4,"target":34962});buf.extend(struct.pack('<'+'f'*len(flat),*flat))
        doc["accessors"].append({"bufferView":i,"componentType":5126,"count":len(flat)//3,"type":"VEC3","min":mn,"max":mx});return i
    pos=attr([-1,0,0,1,0,0,0,1,0],[-1,0,0],[1,1,0])
    targets=[]
    for i in range(len(names)):
        delta=(i+1)*.018;targets.append({"POSITION":attr([0,0,0,0,0,0,delta,0,0],[0,0,0],[delta,0,0])})
    doc["meshes"]=[{"name":"Mouth","extras":{"targetNames":names},"weights":[0]*len(names),"primitives":[{"attributes":{"POSITION":pos},"targets":targets}]}];doc["buffers"]=[{"byteLength":len(buf)}]
    j=json.dumps(doc,separators=(',',':')).encode();j+=b' '*((-len(j))%4)
    total=12+8+len(j)+8+len(buf);(p/(name+'.glb')).write_bytes(struct.pack('<III',0x46546c67,2,total)+struct.pack('<II',len(j),0x4e4f534a)+j+struct.pack('<II',len(buf),0x004e4942)+buf)
(p/"已知时标.json").write_text(json.dumps({"mouthCues":[{"start":0,"end":.25,"value":"X"},{"start":.25,"end":.75,"value":"D"},{"start":.75,"end":1.25,"value":"E"},{"start":1.25,"end":1.75,"value":"F"},{"start":1.75,"end":2,"value":"X"}]},indent=2),encoding='utf8')

# 单独验证 VRM 1 的 node/index/weight 如何驱动不带元音名称的作者形态。
src=(p/"自定义面部.glb").read_bytes();n=struct.unpack_from("<I",src,12)[0];doc=json.loads(src[20:20+n]);binary=src[20+n:]
doc["extensionsUsed"]=["VRMC_vrm"];doc["extensions"]={"VRMC_vrm":{"specVersion":"1.0","expressions":{"preset":{
    "oh":{"morphTargetBinds":[{"node":0,"index":5,"weight":.4},{"node":0,"index":2,"weight":.2}]},
    "aa":{"isBinary":True,"morphTargetBinds":[{"node":0,"index":5,"weight":.6}]}
}}}}
j=json.dumps(doc,separators=(",",":")).encode();j+=b" "*((-len(j))%4)
(p/"VRM1元音绑定.glb").write_bytes(struct.pack("<III",0x46546c67,2,20+len(j)+len(binary))+struct.pack("<II",len(j),0x4e4f534a)+j+binary)
