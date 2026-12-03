"""生成已知角度的原创 BVH，连同独立 VRM 与两副发行演员写入便携工程。"""
from pathlib import Path
import hashlib, json, math, struct, sys

root=Path(__file__).resolve().parents[3]
raw=Path(sys.argv[1]); out=Path(sys.argv[2]); out.mkdir(parents=True,exist_ok=True)
def joint(name,offset,*children):return name,offset,children
def arm(side,sign):
    return joint(side+'Shoulder',(sign*8,4,0),joint(side+'Arm',(sign*10,0,0),
        joint(side+'ForeArm',(sign*30,0,0),joint(side+'Hand',(sign*23,0,0)))))
def leg(side,sign):
    return joint(side+'UpLeg',(sign*10,-4,0),joint(side+'Leg',(0,-40,0),joint(side+'Foot',(0,-36,0))))
tree=joint('Hips',(0,100,0),joint('Spine',(0,20,0),joint('Chest',(0,18,0),
    joint('Neck',(0,16,0),joint('Head',(0,14,0))),arm('Left',1),arm('Right',-1))),leg('Left',1),leg('Right',-1))
lines=['HIERARCHY'];names=[]
def emit(node,depth=0):
    name,offset,children=node;names.append(name); prefix='  '*depth
    lines.extend([prefix+('ROOT ' if not depth else 'JOINT ')+name,prefix+'{',
        prefix+'  OFFSET '+' '.join(map(str,offset)),prefix+'  CHANNELS '+('6 Xposition Yposition Zposition ' if not depth else '3 ')+'Zrotation Xrotation Yrotation'])
    for child in children:emit(child,depth+1)
    if not children:lines.extend([prefix+'  End Site',prefix+'  {',prefix+'    OFFSET 0 2 0',prefix+'  }'])
    lines.append(prefix+'}')
emit(tree);lines.extend(['MOTION','Frames: 25','Frame Time: 0.041666666667'])
for frame in range(25):
    t=1-abs(frame-12)/12
    v=[80*t,20*t,40*t]
    for name in names:
        v.extend([(-43 if name=='RightArm' else -36 if name=='RightForeArm' else 12 if name=='LeftLeg' else 0)*t,0,0])
    lines.append(' '.join(format(x,'.7g') for x in v))
def put(folder,ext,data):
    key=hashlib.sha256(data).hexdigest(); path=out/folder/(key+ext);path.parent.mkdir(exist_ok=True)
    path.write_bytes(data);return key
sources=[('标定手势',('\n'.join(lines)+'\n').encode()),('CMU', (root/'Evidence/MotionSource/CMU-01_01.bvh').read_bytes()),
         ('Example1',(root/'Evidence/BvhFormat/Example1.bvh').read_bytes())]
style=Path(sys.argv[3]);sources.append(('100STYLE',style.read_bytes()))
motions=[{'asset':'bvh:'+put('Motions','.bvh',b),'name':n,'joints':[]} for n,b in sources]
asset='castglb:'+put('Models','.glb',raw.read_bytes())
def actor(id,asset,x):return dict(id=id,name=id,asset=asset,position=dict(x=x,y=0,z=0),yaw=0)
doc=dict(version=1,title='动作重定向验收',fps=24,duration=100,stage=dict(set='Studio',weather='Clear',intensity=1,hour=12),importedMotions=motions,
    shots=[dict(id='three',name='三副骨架的同机位',start=0,keys=[dict(frame=0,position=dict(x=0,y=1.25,z=-6.7),aim=dict(x=0,y=.95,z=0),focal=33,focus=6.7,aperture=16)])],
    importedCast=[dict(asset=asset,name='原始外部 VRoid',scale=.82,yaw=0,idle='(none)',walk='(none)',run='(none)',
        faces=[dict(semantic='smile',source='Target 3')])],
    actors=[actor('pilot','HarborPilot',-2),actor('vrm',asset,0),actor('vroidBuiltin','Sakurada',2)])
for a in doc['actors']:a['actions']=[dict(start=0,length=25,blend=0,clip=motions[0]['asset'],speed=1)]
(out/'跨骨架.director').write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8')
# 给独立测试副本追加一条真正的 glTF 动作，用来检查外部演员的原生动作与 BVH 的覆盖顺序。
original=raw.read_bytes();jsonlen=struct.unpack_from('<I',original,12)[0]
gltf=json.loads(original[20:20+jsonlen]);buf=bytearray(original[28+jsonlen:])
def accessor(data,count,kind):
    while len(buf)%4:buf.append(0)
    offset=len(buf);buf.extend(data)
    view=len(gltf['bufferViews']);gltf['bufferViews'].append(dict(buffer=0,byteOffset=offset,byteLength=len(data)))
    index=len(gltf['accessors']);gltf['accessors'].append(dict(bufferView=view,componentType=5126,count=count,type=kind))
    return index
times=accessor(struct.pack('<2f',0,.5),2,'SCALAR');gltf['accessors'][times].update(min=[0],max=[.5])
rot=accessor(struct.pack('<8f',0,0,0,1,math.sin(math.radians(28)),0,0,math.cos(math.radians(28))),2,'VEC4')
node=next(i for i,n in enumerate(gltf['nodes']) if n.get('name')=='J_Bip_R_LowerArm')
gltf['animations']=[dict(name='源前臂',samplers=[dict(input=times,output=rot,interpolation='LINEAR')],channels=[dict(sampler=0,target=dict(node=node,path='rotation'))])]
gltf['buffers'][0]['byteLength']=len(buf);treebytes=json.dumps(gltf,ensure_ascii=False,separators=(',',':')).encode('utf8')
treebytes+=b' '*(-len(treebytes)%4);assetbin=struct.pack('<4sIIII',b'glTF',2,28+len(treebytes)+len(buf),len(treebytes),0x4e4f534a)+treebytes+struct.pack('<II',len(buf),0x004e4942)+buf
nativeAsset='castglb:'+put('Models','.glb',assetbin)
single=doc.copy();single['actors']=[dict(doc['actors'][1],asset=nativeAsset)];single['importedCast']=[dict(doc['importedCast'][0],asset=nativeAsset)]
(out/'原生混排.director').write_text(json.dumps(single,ensure_ascii=False,indent=2),'utf8')
print(out/'跨骨架.director')
