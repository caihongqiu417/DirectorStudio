"""制作原创 3 骨雕塑检具与 2 秒屈伸动作。只需要 Python 和 NumPy。"""
import hashlib
import json
import math
import struct
from pathlib import Path

import numpy as np


root = Path(__file__).resolve().parents[3]
examples = root / "Assets/StreamingAssets/Examples"
out = root / "Evidence/JointShapes"
out.mkdir(parents=True, exist_ok=True)
binary = bytearray()
views, accessors = [], []


def data(values, dtype, kind, component, *, bounds=False):
    array = np.asarray(values, dtype=dtype)
    binary.extend(b"\0" * (-len(binary) % 4))
    views.append(dict(buffer=0, byteOffset=len(binary), byteLength=array.nbytes))
    binary.extend(array.tobytes())
    accessor = dict(bufferView=len(views)-1, componentType=component, type=kind, count=len(array))
    if bounds:
        coord = array.reshape(len(array), -1)
        accessor.update(min=coord.min(axis=0).tolist(), max=coord.max(axis=0).tolist())
    accessors.append(accessor)
    return len(accessors)-1


def bell(x, center, width):
    return math.exp(-((x-center)/width)**2)


def normals(vertices, faces):
    values = np.zeros_like(vertices)
    a, b, c = faces.T
    normal = np.cross(vertices[b]-vertices[a], vertices[c]-vertices[a])
    for index in (a, b, c):
        np.add.at(values, index, normal)
    length = np.linalg.norm(values, axis=1, keepdims=True)
    return values / np.maximum(length, 1.e-8)


# 横断面由肩端、肱部、肘尖、前臂和腕端的半径控制，形态全部在绑定空间里雕出。
rings, sides = 71, 48
profile = [(0,.003),(.035,.083),(.10,.108),(.21,.090),(.31,.075),(.39,.061),
           (.435,.059),(.49,.071),(.56,.075),(.67,.058),(.75,.039),(.79,.035),
           (.82,.049),(.89,.041),(.92,.006)]
positions, flex, wrist, joints, weights, indices = [], [], [], [], [], []
for i in range(rings):
    x = .92*i/(rings-1)
    radius = np.interp(x, *zip(*profile))
    for j in range(sides):
        t = 2*math.pi*j/sides
        y, z = math.cos(t), math.sin(t)
        positions.append([x, 1.17 + radius*y, radius*z*(.93-.19*bell(x,.84,.11))])
        belly = bell(x,.262,.103) * max(0,y)**1.25
        crease = bell(x,.40,.034)*max(0,y)
        flex.append([0, .093*belly-.018*crease, .021*bell(x,.265,.115)*z])
        wrist.append([0, .016*bell(x,.788,.024)*y, .016*bell(x,.788,.024)*z])
        elbow = float(np.clip((x-.369)/.087,0,1))
        hand = float(np.clip((x-.747)/.067,0,1))
        joints.append([0,1,2,0]); weights.append([1-elbow,elbow-hand,hand,0])
        if i+1<rings:
            a=i*sides+j; b=i*sides+(j+1)%sides; c=a+sides; d=b+sides
            indices.extend([(a,b,c),(b,d,c)])
for j in range(1,sides-1):
    indices.extend([(0,j+1,j),((rings-1)*sides,(rings-1)*sides+j,(rings-1)*sides+j+1)])
v=np.asarray(positions,dtype="<f4"); tri=np.asarray(indices,dtype="<u2")
n=normals(v,tri)
attributes=dict(POSITION=data(v,"<f4","VEC3",5126,bounds=True),NORMAL=data(n,"<f4","VEC3",5126),
                JOINTS_0=data(joints,"<u2","VEC4",5123),WEIGHTS_0=data(weights,"<f4","VEC4",5126))
targets=[]
for deformation in (flex,wrist):
    delta=np.asarray(deformation,dtype="<f4")
    targets.append(dict(POSITION=data(delta,"<f4","VEC3",5126,bounds=True),
                        NORMAL=data(normals(v+delta,tri)-n,"<f4","VEC3",5126)))
primitives=[dict(attributes=attributes,indices=data(tri.ravel(),"<u2","SCALAR",5123),material=0,targets=targets)]
bind=[]
for point in ((0,1.17,0),(.42,1.17,0),(.78,1.17,0)):
    inverse=np.eye(4);inverse[:3,3]=-np.asarray(point);bind.append(inverse.T.reshape(16))
skin=dict(name="三骨手臂",joints=[1,2,3],skeleton=1,inverseBindMatrices=data(bind,"<f4","MAT4",5126))
times=data([0,.5,1.,1.5,2.],"<f4","SCALAR",5126,bounds=True)
quats=[[0,0,math.sin(math.radians(a/2)),math.cos(math.radians(a/2))] for a in [0,32,105,54,0]]
take=dict(name="Elbow bend",samplers=[dict(input=times,output=data(quats,"<f4","VEC4",5126),interpolation="LINEAR")],
          channels=[dict(sampler=0,target=dict(node=2,path="rotation"))])
gltf=dict(asset=dict(version="2.0",generator="Director Studio joint-shape study",copyright="Original calibration sculpture, shape keys and motion made for Director Studio."),
          scene=0,scenes=[dict(nodes=[0,4])],
          nodes=[dict(name="Rig",children=[1]),dict(name="UpperArm",translation=[0,1.17,0],children=[2]),
                 dict(name="Elbow",translation=[.42,0,0],children=[3]),dict(name="Wrist",translation=[.36,0,0]),
                 dict(name="Arm study",mesh=0,skin=0)],
          meshes=[dict(name="Clay arm",primitives=primitives,weights=[0,0],extras=dict(targetNames=["BicepsFlex","WristCuff"]))],
          materials=[dict(name="Terracotta",pbrMetallicRoughness=dict(baseColorFactor=[.50,.21,.115,1],metallicFactor=.04,roughnessFactor=.58))],
          skins=[skin],animations=[take],buffers=[dict(byteLength=len(binary))],bufferViews=views,accessors=accessors)
metadata=json.dumps(gltf,ensure_ascii=False,separators=(",",":")).encode()
metadata+=b" "*(-len(metadata)%4);binary.extend(b"\0"*(-len(binary)%4))
glb=struct.pack("<4sII",b"glTF",2,28+len(metadata)+len(binary))+struct.pack("<I4s",len(metadata),b"JSON")+metadata+struct.pack("<I4s",len(binary),b"BIN\0")+binary
sha=hashlib.sha256(glb).hexdigest(); asset="castglb:"+sha

def vec(x,y,z):
    return dict(x=x,y=y,z=z)

driver=dict(id="biceps",enabled=True,parent="Rig/UpperArm",joint="Rig/UpperArm/Elbow",child="Rig/UpperArm/Elbow/Wrist",
            shape="BicepsFlex",startAngle=15,peakAngle=105,strength=.82)
actor=dict(id="arm",asset=asset,name="陶塑手臂",position=vec(0,0,0),yaw=0,path=[],poses=[],shapeDrivers=[driver],
           face=[dict(frame=0,sourceShapes=[dict(name="BicepsFlex",weight=.10),dict(name="WristCuff",weight=.42)])],
           actions=[dict(start=0,length=49,blend=0,speed=1,clip="Elbow bend",sourceSeconds=0,upperBody=False)])
doc=dict(version=1,title="屈肘 · 姿势驱动的修形",fps=24,duration=49,canvasWidth=1280,canvasHeight=720,pictureSamples=48,movieSamples=32,rayBounces=4,
         stage=dict(set="Studio",weather="Clear",hour=14.4,intensity=.65,seed=17,wind=0,rain=0),stageCues=[],props=[],dialogue=[],
         shots=[dict(id="study",name="屈伸侧面",target="",start=0,keys=[dict(frame=0,position=vec(-.42,1.48,-1.76),aim=vec(-.42,1.37,0),focal=49,focus=1.763,aperture=11)])],
         importedCast=[dict(asset=asset,name="陶塑手臂",sourceName="Clay Arm.glb",scale=1,yaw=0,idle="Elbow bend",walk="",run="",joints=[],faces=[])],actors=[actor],
         lamps=[dict(id="key",name="左侧软光",position=vec(-1.1,2.24,-1.02),color=dict(r=1,g=.84,b=.70,a=1),intensity=3.2,previewPowerScale=.7,radius=.44,range=6,enabled=True),
                dict(id="rim",name="轮廓光",position=vec(.38,1.94,.46),color=dict(r=.64,g=.78,b=1,a=1),intensity=2.1,previewPowerScale=.6,radius=.32,range=4,enabled=True)])
for folder in [examples,out]:
    (folder/"Models").mkdir(parents=True,exist_ok=True)
    (folder/"Models"/(sha+".glb")).write_bytes(glb)
    (folder/"JointShapeStudy.director").write_text(json.dumps(doc,ensure_ascii=False,indent=2),encoding="utf8")
driver["enabled"]=False
(out/"disabled.director").write_text(json.dumps(doc,ensure_ascii=False,indent=2),encoding="utf8")
print(sha,len(glb))
