"""Load the exported cast through the standalone Windows player's ordinary movie path."""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import cv2
from PIL import Image, ImageDraw, ImageFont

def vec(x,y,z):
    return dict(x=x,y=y,z=z)

def shot(frame, pos, aim, focal):
    return dict(id=f'camera-{frame}', name=f'Camera {frame}', start=frame,
                keys=[dict(frame=frame,position=vec(*pos),aim=vec(*aim),focal=focal,aperture=12,focus=2)])

def face(frame, **channels):
    return dict(frame=frame, sourceShapes=[dict(name=c,weight=channels.get(c,0)) for c in ('MouthSmile','JawOpen','BrowRaise','EyeBlink')])

def main(player,source,out):
    out.mkdir(parents=True,exist_ok=True)
    preset=json.loads(source.with_suffix('.json').read_text('utf8'))
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    assert preset['asset']=='castglb:'+digest
    models=out/'Models'
    models.mkdir(exist_ok=True)
    shutil.copyfile(source, models/(digest+'.glb'))
    front=(0.05,1.02,3.25)
    bust=(.11,1.47,1.05)
    aim=(0,.84,0)
    face_aim=(0,1.46,.015)
    profile=(2.85,1.05,.37)
    gesture=dict(start=16,fadeIn=2,hold=3,fadeOut=2,weight=1,joints=[
        dict(joint='LeftUpperArm',degrees=vec(-36,0,-30)),dict(joint='LeftForearm',degrees=vec(-52,0,-12))])
    name='Rain'
    cast=dict(id='rain',asset=preset['asset'],name=name,position=vec(0,0,0),yaw=0,
              poses=[gesture],face=[face(0),face(23),face(25,MouthSmile=.85,BrowRaise=.5),
              face(27,MouthSmile=.85,BrowRaise=.5),face(29,EyeBlink=1),face(31,EyeBlink=1),face(33,JawOpen=.95),face(35,JawOpen=.95)])
    doc=dict(version=1,title='Rain · 全身试镜',fps=24,duration=36,canvasWidth=800,canvasHeight=600,
             importedCast=[preset],actors=[cast],
             shots=[shot(0,front,aim,44),shot(8,profile,aim,39),shot(16,front,aim,44),shot(23,bust,face_aim,57)],
             stage=dict(set='Studio',weather='Clear',hour=14,intensity=.5),
             lamps=[dict(id='left',name='主光',position=vec(-1.7,2.6,1.6),intensity=3.3,radius=.4,range=5,enabled=True,color=dict(r=1,g=.94,b=.87,a=1)),
                    dict(id='right',name='补光',position=vec(1.3,1.7,1.6),intensity=1.65,radius=.45,range=4,enabled=True,color=dict(r=.85,g=.91,b=1,a=1))])
    project=out/'试镜.director'
    project.write_text(json.dumps(doc,ensure_ascii=False,indent=2),'utf8')
    movie=out/'Rain.mp4'
    subprocess.run([str(player),'-batchmode','-force-d3d11','-logFile',str(out/'Player.log'),'--render',str(project),str(movie),'--width','800','--height','600'],cwd=player.parent,check=True,timeout=230)
    cap=cv2.VideoCapture(str(movie))
    shots=[(1,'正面 · 全身'),(9,'侧面 · 全身'),(19,'上身 · 抬臂'),(23,'中性'),(26,'嘴角与眉'),(30,'闭眼'),(34,'开口')]
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
    for frame,title in shots:
        cap.set(cv2.CAP_PROP_POS_FRAMES,frame)
        ok,p=cap.read()
        assert ok,(movie,frame)
        im=Image.fromarray(cv2.cvtColor(p,cv2.COLOR_BGR2RGB))
        im.save(out/f'{frame:02}.jpg',quality=94)
    sheet=Image.new('RGB',(1000,624),'#151b21')
    draw=ImageDraw.Draw(sheet)
    for k,(frame,title) in enumerate(shots):
        im=Image.open(out/f'{frame:02}.jpg')
        if k<3:
            col,left,top,w,h=k,k*333,0,333,250
        else:
            col=k-3;left=col*250;top=288;w=250;h=250
            im=im.crop((100,0,700,600))
        sheet.paste(im.resize((w,h),Image.Resampling.LANCZOS),(left,top))
        draw.text((left+8,top+h+4),title,font=font,fill='white')
    sheet.save(out/'Rain-演员试镜.jpg',quality=93)
    cap.release()

if __name__=='__main__':
    main(*(Path(x).resolve() for x in sys.argv[1:]))

