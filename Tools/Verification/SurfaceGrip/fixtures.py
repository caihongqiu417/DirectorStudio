from pathlib import Path
import struct,json,hashlib,shutil,sys,math
import numpy as np

root=Path(__file__).resolve().parents[3];out=Path(sys.argv[1]).resolve();external=Path(sys.argv[2]).resolve()
out.mkdir(parents=True,exist_ok=True);(out/'Models').mkdir(exist_ok=True)
def read(p):return json.loads(p.read_text('utf-8-sig'))
def put(p):
    q=out/'Models'/p.name;q.parent.mkdir(exist_ok=True);shutil.copyfile(p,q);return q
def vec(x,y,z):return dict(x=x,y=y,z=z)
def wrist():
    # Original specimen: a genuinely singly weighted palm block and one named wrist, no finger bones.
    vertices=np.array([[x*.065,.99+y*.018,z*.027] for x,y,z in ((-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1))],dtype='<f4')
    faces=np.array([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7],dtype='<u2')
    bi=np.eye(4,dtype='<f4');bi[1,3]=-1.;buf=bytearray();views=[];acc=[]
    def store(a,t,ctype,n,ext=False):
        while len(buf)%4:buf.append(0)
        offset=len(buf);val=a.tobytes();buf.extend(val);views.append(dict(buffer=0,byteOffset=offset,byteLength=len(val)))
        ac=dict(bufferView=len(views)-1,componentType=ctype,count=n,type=t)
        if ext:ac.update(min=a.min(axis=0).tolist(),max=a.max(axis=0).tolist())
        acc.append(ac);return len(acc)-1
    p=store(vertices,'VEC3',5126,8,True);j=store(np.zeros((8,4),dtype='<u2'),'VEC4',5123,8);weight=np.zeros((8,4),dtype='<f4');weight[:,0]=1
    w=store(weight,'VEC4',5126,8);i=store(faces,'SCALAR',5123,len(faces));b=store(bi.T.copy(),'MAT4',5126,1)
    nodes=[dict(name='Actor',children=[1,2]),dict(name='J_Bip_R_Hand',translation=[0,1,0]),dict(name='Palm block',mesh=0,skin=0)]
    doc=dict(asset=dict(version='2.0'),nodes=nodes,skins=[dict(joints=[1],inverseBindMatrices=b)],scenes=[dict(nodes=[0])],scene=0,meshes=[dict(primitives=[dict(attributes=dict(POSITION=p,JOINTS_0=j,WEIGHTS_0=w),indices=i)])],bufferViews=views,accessors=acc,buffers=[dict(byteLength=len(buf))]);txt=json.dumps(doc,separators=(',',':')).encode()
    txt+=b' '*((-len(txt))%4);buf+=b'\0'*((-len(buf))%4)
    binary=struct.pack('<4sII',b'glTF',2,28+len(txt)+len(buf))+struct.pack('<I4s',len(txt),b'JSON')+txt+struct.pack('<I4s',len(buf),b'BIN\0')+buf
    key=hashlib.sha256(binary).hexdigest();(out/'Models'/f'{key}.glb').write_bytes(binary);return 'castglb:'+key

def cup():
    verts=[];faces=[]
    sides=48
    shell=[(.001,0),(.035,0),(.040,.007),(.040,.097),(.038,.100),(.035,.096),(.035,.009),(.001,.009)]
    for r,y in shell:
        for j in range(sides):
            a=2*math.pi*j/sides;verts.append((r*math.cos(a),y,r*math.sin(a)))
    def ring(offset,count,steps):
        for i in range(count-1):
            for j in range(steps):
                a=offset+i*steps+j;b=offset+i*steps+(j+1)%steps
                faces.extend((a,a+steps,b,b,a+steps,b+steps))
    ring(0,len(shell),sides)
    n=len(verts);steps=16
    # 圆杆把手露在杯身右侧，外弧中点确定在模型空间的(0.071,0.051,0)米。
    for i in range(33):
        a=-math.pi*.5+math.pi*i/32
        for j in range(steps):
            t=2*math.pi*j/steps
            verts.append((.037+(.028+.006*math.cos(t))*math.cos(a),.051+(.032+.006*math.cos(t))*math.sin(a),.006*math.sin(t)))
    ring(n,33,steps)
    pos=b''.join(struct.pack('<3f',*v) for v in verts)
    ids=b''.join(struct.pack('<H',v) for v in faces)
    data=pos+ids;data+=b'\x00'*(-len(data)%4)
    doc={'asset':{'version':'2.0','generator':'DirectorStudio QA','copyright':'Original validation geometry, CC0'},
         'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'mesh':0,'name':'现场杯子'}],
         'meshes':[{'primitives':[{'attributes':{'POSITION':0},'indices':1,'material':0}]}],
         'buffers':[{'byteLength':len(data)}],
         'bufferViews':[{'buffer':0,'byteOffset':0,'byteLength':len(pos),'target':34962},
                        {'buffer':0,'byteOffset':len(pos),'byteLength':len(ids),'target':34963}],
         'accessors':[{'bufferView':0,'componentType':5126,'type':'VEC3','count':len(verts),
                       'min':list(map(min,zip(*verts))),'max':list(map(max,zip(*verts)))},
                      {'bufferView':1,'componentType':5123,'type':'SCALAR','count':len(faces)}],
         'materials':[{'name':'青釉','doubleSided':True,'pbrMetallicRoughness':{'baseColorFactor':[.04,.40,.44,1],'metallicFactor':0,'roughnessFactor':.3}}]}
    h=json.dumps(doc,ensure_ascii=False,separators=(',',':')).encode()
    h+=b' '*(-len(h)%4)
    return struct.pack('<4sII',b'glTF',2,28+len(h)+len(data))+struct.pack('<I4s',len(h),b'JSON')+h+struct.pack('<I4s',len(data),b'BIN\x00')+data


story=root/'Assets/StreamingAssets/Examples/BvhExchange.director'
actor_file=external.read_bytes();actor_hash=hashlib.sha256(actor_file).hexdigest();(out/'Models'/(actor_hash+'.glb')).write_bytes(actor_file)
cup_data=cup();cup_key=hashlib.sha256(cup_data).hexdigest();(out/'Models'/(cup_key+'.glb')).write_bytes(cup_data)
for case in ('单人罗盘','单人杯柄','外部VRM杯柄','单腕无指杯柄'):
    cp=case=='单人罗盘';src=read(story)
    if cp:
        p=next(x for x in src['props'] if x['id']=='compass');put(story.parent/'Models'/f"{p['asset'].split(':')[-1]}.glb");a=src['actors'][1]
    else:
        p=dict(id='mug',asset='glb:'+cup_key,name='原创青釉杯',position=vec(.3,1.,0),rotation=vec(0,0,0));a=dict(asset='HarborPilot')
    p.update(wear=[],motion=[],scale=vec(1.15,.82,1.41));src['props']=[p]
    if case in ('外部VRM杯柄','单腕无指杯柄'):
        key=wrist() if case.startswith('单腕') else 'castglb:'+actor_hash;a['asset']=key
        src['importedCast']=[dict(asset=key,name=case,scale=.82,yaw=0,idle='(none)',walk='(none)',run='(none)')]
    a.update(name=case,id='holder',actions=[],poses=[],face=[],position=vec(0,0,0),yaw=0,path=[dict(frame=0,position=vec(0,0,0),yaw=5),dict(frame=36,position=vec(.4,0,.23),yaw=144)])
    shot=dict(id='fixed',name='手部近景',start=0,keys=[dict(frame=0,position=vec(.8,1.5,-2.2),aim=vec(0,1.1,0),focal=48,aperture=11,focus=2.2)])
    src.update(actors=[a],handoffs=[],contacts=[],duration=48,dialogue=[],importedMotions=[],look={},stageCues=[],stage=dict(set='Studio',weather='Clear'),shots=[shot],title=case)
    (out/(case+'.director')).write_text(json.dumps(src,ensure_ascii=False),'utf-8')
