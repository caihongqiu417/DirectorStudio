"""校验两张分镜的切点、推近、解码方向、竖幅留边和声音。只运行独立 Windows 客户端。"""
from pathlib import Path
import copy,hashlib,json,os,subprocess,wave
import numpy as np
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1];out=root/'Evidence/Animatic';out.mkdir(exist_ok=True,parents=True)
exe=Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))
media=out/'LookMedia';media.mkdir(exist_ok=True)
def panel(i,w,h):
    image=Image.new('RGB',(w,h),(192,47,31) if i==0 else (29,58,195))
    draw=ImageDraw.Draw(image)
    draw.rectangle((3,3,22,18),fill=(0,230,0));draw.rectangle((3,h-19,22,h-3),fill=(215,205,0))
    draw.rectangle((w//2-3,h//2-8,w//2+3,h//2+8),fill=(250,250,250))
    img=out/('草图'+str(i)+'.png');image.save(img)
    name=hashlib.sha256(img.read_bytes()).hexdigest()+'.img';(media/name).write_bytes(img.read_bytes())
    return dict(id='p'+str(i),name='草图'+str(i),image='LookMedia/'+name,frame=0,separateCut=True,cut=0 if i==0 else 6,
                zoomIn=1,zoomOut=1.55 if i==0 else 1,imageWidth=w,imageHeight=h,canvasWidth=320,canvasHeight=180,feet=[],shot='')
proj=json.loads((root/'Assets/StreamingAssets/Examples/AntiqueCamera.director').read_text('utf8'))
proj.update(title='声画分镜',duration=12,fps=24,canvasWidth=320,canvasHeight=180,actors=[],props=[],shots=[],lamps=[],
            boards=[panel(0,160,90),panel(1,60,90)])
aud=out/'Media';aud.mkdir(exist_ok=True)
pcm=(np.sin(2*np.pi*380*np.arange(24000)/48000)*5600).astype('<i2')
with wave.open(str(aud/'指南.wav'),'wb') as wav:wav.setparams((1,2,48000,24000,'NONE',''));wav.writeframes(pcm.tobytes())
proj['dialogue']=[dict(id='speech',actor='',text='从草图开始。',start=0,length=12,audio='Media/指南.wav')]
src=out/'声画分镜.director';dst=out/'声画分镜.mp4';src.write_text(json.dumps(proj,ensure_ascii=False,indent=2),'utf8')
cmd=[str(exe),'-batchmode','-force-d3d11','-logFile',str(out/'client.log'),'--animatic',str(src),str(dst)]
r=subprocess.run(cmd,cwd=exe.parent)
if r.returncode:raise RuntimeError((out/'client.log').read_text('utf8',errors='replace')[-2200:])
raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(dst),'-f','rawvideo','-pix_fmt','rgb24','-'])
frames=np.frombuffer(raw,dtype=np.uint8).reshape((-1,180,320,3))
assert len(frames)==12
f0,f5,f6=frames[0],frames[5],frames[6]
marks=[f0[21,24],f0[151,24],f5[60,207],f6[72,184],f6[75,18]]
score=lambda a,r,g,b:max(abs(a.astype(int)-np.array([r,g,b])))
assert score(marks[0],0,230,0)<32 and score(marks[1],215,205,0)<32,marks
assert score(marks[2],192,47,31)<32 and score(marks[3],29,58,195)<32 and max(marks[4])<10,marks
def light_count(f):return int(((f[:,:,0]>214)&(f[:,:,1]>214)&(f[:,:,2]>214)).sum())
assert light_count(f5)>1.6*light_count(f0)
sound=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(dst),'-f','s16le','-ac','1','-ar','48000','-']),dtype='<i2').astype(float)
facts=dict(画面数=len(frames),切换到第二张=6,图像上下顺序正确=True,首帧亮标面积=light_count(f0),推进后亮标面积=light_count(f5),配音RMS=float(np.sqrt((sound**2).mean())))
assert facts['配音RMS']>900
for num in (0,5,6):Image.fromarray(frames[num]).save(out/(str(num)+'.png'))
(out/'剪辑实测.json').write_text(json.dumps(facts,ensure_ascii=False,indent=2),'utf8')
print(facts,flush=True)
