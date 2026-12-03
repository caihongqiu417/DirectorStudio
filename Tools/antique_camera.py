"""建立可编辑的静物工作室。源模型见原作者记录，未改动原 GLB 字节。"""
import argparse,hashlib,json,math,os,pathlib,shutil,subprocess
from PIL import Image,ImageDraw
root=pathlib.Path(__file__).resolve().parents[1]
work=root/'Evidence'/'Art'
parser=argparse.ArgumentParser();parser.add_argument('--four',action='store_true');parser.add_argument('--final',action='store_true');parser.add_argument('--angle',type=int,default=30)
arg=parser.parse_args()
source=work/'Reference'/'AntiqueCamera.glb'
digest=hashlib.sha256(source.read_bytes()).hexdigest()
models=work/'Models';models.mkdir(exist_ok=True)
shutil.copyfile(source,models/(digest+'.glb'))
def v(x,y,z):return dict(x=x,y=y,z=z)
def rgb(r,g,b):return dict(r=r,g=g,b=b,a=1)
def lamp(id,p,c,i,r):
    return dict(id=id,name=id,position=v(*p),color=rgb(*c),intensity=i,radius=r,range=12,enabled=True)
def project(angle):
    radians=math.radians(angle)
    focus=[0,1.45,0];dist=2.35
    camera=v(dist*math.sin(radians),1.49,dist*math.cos(radians))
    return dict(version=1,title='旧相机 · 黄铜与皮腔',duration=96,fps=24,canvasWidth=1080,canvasHeight=1080,
          pictureSamples=128,movieSamples=48,rayBounces=6,actors=[],stageCues=[],dialogue=[],
          stage=dict(set='Studio',seed=6,hour=20,weather='Clear',intensity=.18,rain=0,wind=0),
          shots=[dict(id='camera',name='黄铜与皮腔',start=0,target='',keys=[dict(frame=0,position=camera,aim=v(*focus),focal=62,focus=dist,aperture=8,ease=True)])],
          props=[dict(id='antique',asset='glb:'+digest,name='木制大画幅相机',position=v(0,0,0),rotation=v(0,0,0),scale=v(.24,.24,.24))],
          lamps=[lamp('琥珀主光',(-1.1,2.5,1.65),(1,.80,.62),4,.75),
                 lamp('冷色轮廓',(1.2,1.86,-.75),(.54,.80,1),4.5,.30),
                 lamp('暗面柔光',(1.1,1.6,1.75),(.8,.88,1),1.0,.65)],
          look=dict(name='器物暖铜',protectSkin=0,atmosphere=0,
            shadow=rgb(.36,.48,.53),highlight=rgb(.95,.80,.65),airTint=rgb(.5,.5,.5),
            nodes=[dict(kind='Split',amount=.16,enabled=True),dict(kind='Saturation',amount=-.12,enabled=True)]))
def render(doc,stem,width,spp):
    src=work/(stem+'.director');src.write_text(json.dumps(doc,indent=2,ensure_ascii=False),'utf8')
    image=work/(stem+'.png');exe=pathlib.Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
    result=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(image)+'.log','--trace-still',str(src),str(image),'--width',str(width),'--samples',str(spp)],cwd=exe.parent)
    if result.returncode:raise RuntimeError(pathlib.Path(str(image)+'.log').read_text('utf8',errors='replace')[-1200:])
    return image
if arg.four:
    sheet=Image.new('RGB',(640,640))
    for i,a in enumerate((30,120,210,300)):
        im=render(project(a),'试机位-'+str(a),320,10)
        sheet.paste(Image.open(im),(320*(i%2),320*(i//2)))
    sheet.save(work/'四向机位.png')
if arg.final:render(project(arg.angle),'旧相机',1080,96)
