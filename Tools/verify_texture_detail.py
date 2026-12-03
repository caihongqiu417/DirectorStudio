"""通过外部 GLB 在真实 Player 检查 4K 表面细节。从源文件投影相同区域，比较各档结果。"""
import hashlib,io,json,os,struct,subprocess
from pathlib import Path
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]
output=root/'Evidence'/'TextureDetail'
models=output/'Models'
models.mkdir(parents=True,exist_ok=True)
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
def vec(x,y,z):return dict(x=x,y=y,z=z)
def light(r,g,b):return dict(r=r,g=g,b=b,a=1)
def make_target():
    # 分辨率板的竖条源宽度为 4 纹素，低于 512 档的一个采样覆盖范围。
    row=np.where((np.arange(4096)//4)%2,223,35).astype('uint8')
    picture=Image.fromarray(np.tile(row,(4096,1)),'L')
    png=io.BytesIO();picture.save(png,format='PNG');buffer=bytearray();views=[]
    def block(data):
        offset=len(buffer);buffer.extend(data);buffer.extend(b'\0'*(-len(buffer)%4))
        views.append(dict(buffer=0,byteOffset=offset,byteLength=len(data)));return len(views)-1
    block(struct.pack('<12f',-1,-1,0,1,-1,0,1,1,0,-1,1,0))
    block(struct.pack('<12f',*([0.,0.,1.]*4)))
    block(struct.pack('<8f',0,0,1,0,1,1,0,1))
    block(struct.pack('<6H',0,1,2,0,2,3));image=block(png.getvalue())
    primitive=dict(attributes={'POSITION':0,'NORMAL':1,'TEXCOORD_0':2},indices=3,material=0)
    doc=dict(asset=dict(version='2.0',generator='DirectorStudio texture test'),scene=0,scenes=[dict(nodes=[0])],
        nodes=[dict(name='分辨率板',mesh=0)],meshes=[dict(primitives=[primitive])],materials=[dict(name='条纹',doubleSided=True,
            pbrMetallicRoughness=dict(baseColorTexture=dict(index=0),metallicFactor=0,roughnessFactor=1))],
        textures=[dict(source=0)],images=[dict(bufferView=image,mimeType='image/png')],
        buffers=[dict(byteLength=len(buffer))],bufferViews=views,accessors=[
            dict(bufferView=0,componentType=5126,count=4,type='VEC3',min=[-1,-1,0],max=[1,1,0]),
            dict(bufferView=1,componentType=5126,count=4,type='VEC3'),dict(bufferView=2,componentType=5126,count=4,type='VEC2'),
            dict(bufferView=3,componentType=5123,count=6,type='SCALAR')])
    desc=json.dumps(doc).encode();desc+=b' '*(-len(desc)%4)
    data=struct.pack('<4sIIII',b'glTF',2,28+len(desc)+len(buffer),len(desc),0x4E4F534A)+desc+struct.pack('<II',len(buffer),0x004E4942)+buffer
    digest=hashlib.sha256(data).hexdigest();(models/(digest+'.glb')).write_bytes(data)
    return digest
digest=make_target()
project=json.loads((root/'Assets/StreamingAssets/Examples/AntiqueCamera.director').read_text('utf8'))
project.update(title='纹理分辨率板',canvasWidth=640,canvasHeight=360,look=dict(name='原色',nodes=[]),shutterAngle=0,
      props=[dict(id='resolution',asset='glb:'+digest,name='分辨率板',position=vec(0,1,0),rotation=vec(0,0,0),scale=vec(1,1,1))],
      lamps=[dict(id='l',name='面光',position=vec(0,1.2,.8),color=light(1,1,1),intensity=.7,radius=.1,range=5,enabled=True)])
project['shots'][0]['keys'][0].update(position=vec(0,1,.63),aim=vec(0,1,0),focus=.63,focal=58,aperture=16)
facts={}
for cap in [512,2048,4096]:
    project['textureDetail']=cap
    source=output/(str(cap)+'.director');target=source.with_suffix('.png');log=source.with_suffix('.log')
    source.write_text(json.dumps(project,ensure_ascii=False),'utf8')
    r=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',str(source),str(target),'--width','640','--samples','12','--no-denoise'],cwd=exe.parent)
    logs=log.read_text('utf8',errors='replace')
    if r.returncode or ('PT_TEXTURE_PAGES max='+str(cap)) not in logs:raise RuntimeError(logs[-1600:])
    color=np.asarray(Image.open(target).convert('L'),dtype=float)
    # 对多行取均值抑制采样噪声，再量中心同一片条纹的明暗幅度。
    scan=np.mean(color[100:240,100:540],axis=0)
    facts[cap]=dict(明暗振幅=float(np.percentile(scan,90)-np.percentile(scan,10)),中心平均=float(scan.mean()))
print(facts,flush=True)
assert facts[4096]['明暗振幅']>facts[512]['明暗振幅']+15,facts
(output/'验证.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
