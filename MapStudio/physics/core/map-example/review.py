"""CPU orthographic review of the recorded mesh pose and measured field section."""
import json
import os
from pathlib import Path
import subprocess
import sys
os.environ.update(OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1')
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)
root = Path(sys.argv[1])
read = lambda name: json.loads((root / (name+'.json')).read_text(encoding='utf8'))
report, obj = read('report'), read('object')
fps, length = report['fps'], report['length']
water = report['sceneInfo']['waterHit']['point']
bed = report['sceneInfo']['bedHit']['point'][1]
keys = ['original','moved','noFeedback']
data = [read(k+'.frames') for k in keys]
tri = np.concatenate([np.array(p['positions']).reshape(-1,3)[np.array(p['indices']).reshape(-1,3)] for p in obj['primitives']])
tri *= obj['scale']
width, height, panel, baseline, scale = 1440, 756, 456, 422, 200
font = {i:ImageFont.truetype('msyh.ttc',i) for i in (16,19,24,28)}
canvas = Image.new('RGB',(width,height),'#0f191e')
draw = ImageDraw.Draw(canvas)
draw.text((24,15),'潮线以西    /    周转箱落水',fill='#faf2da',font=font[28])
draw.text((24,62),'造境网格   ·   同一手部代理动作   ·   橙点代表手部球心   ·   水面线为网格中央截面',fill='#b1c5cf',font=font[19])
for col,(title,subtitle) in enumerate([
    ('01   提起后松手','第 18 帧松手'),
    ('02   将箱子移开 1.2 米','手的轨迹保持不变'),
    ('03   关闭水力反馈','保留波纹，取消作用在箱子上的水力')]):
    x = 24+col*468
    draw.rectangle([x,107,x+panel,637],fill='#20323c')
    draw.text((x+16,117),title,font=font[24],fill='#ffdfab')
    draw.text((x+16,153),subtitle,font=font[16],fill='#b6c6c8')
    draw.rectangle([x,baseline,x+panel,round(baseline-bed*scale)],fill='#194558')
    draw.line([x,round(baseline-bed*scale),x+panel,round(baseline-bed*scale)],fill='#aa9779',width=3)
    draw.text((x+7,baseline-28),'0 m',font=font[16],fill='#b6dfe5')
    draw.text((x+7,620),'海床近似平面',font=font[16],fill='#c7b495')
bg=np.asarray(canvas).copy()

def render_mesh(img,r,center):
    v=np.array(r['rotation'][:3])
    t=2*np.cross(v,tri)
    xyz=tri+r['rotation'][3]*t+np.cross(v,t)+r['position']
    n=np.cross(xyz[:,1]-xyz[:,0],xyz[:,2]-xyz[:,0])
    mask=n[:,0]>1e-10
    xyz, n = xyz[mask], n[mask]
    n /= np.maximum(1e-10,np.linalg.norm(n,axis=1,keepdims=True))
    lamp = np.maximum(0,n@np.array([.65,.68,.33]))
    colors = ((.45+.55*lamp[:,None])*np.array([236,185,110])).astype(np.uint8).tolist()
    faces=np.rint((xyz[:,:,[2,1]]-[water[2],water[1]])*(-scale)+[center,baseline]).astype(np.int32)
    for k in np.argsort(xyz[:,:,0].mean(axis=1)):
        cv2.fillConvexPoly(img,faces[k],colors[k],cv2.LINE_8)

def frame(i):
    img=bg.copy()
    for col,rows in enumerate(data):
        r=rows[i]
        x = 24+col*468
        center=x+108
        render_mesh(img,r,center)
        pos=(round(center-scale*(r['palm'][2]-water[2])), round(baseline-scale*r['palm'][1]))
        cv2.circle(img,pos,11,(253,130,66),-1,cv2.LINE_AA)
        cv2.circle(img,pos,3,(255,239,207),-1,cv2.LINE_AA)
        p=np.array(r['profile'])
        section=np.rint(np.stack([np.linspace(center+400,center-400,len(p)),baseline-scale*p],axis=1)).astype(np.int32)
        crop=img[:,x:x+panel]
        cv2.polylines(crop,[section-[x,0]],False,(133,223,226),2,cv2.LINE_AA)
        cv2.putText(img,'Y %+5.3f m' % r['center'][1],(x+14,674),0,.67,(208,239,255),1,cv2.LINE_AA)
        cv2.putText(img,'wave %4.1f mm' % (1000*r['wave']),(x+210,674),0,.64,(126,217,219),1,cv2.LINE_AA)
    cv2.putText(img,'F%03d   /   %d FPS' % (i,fps),(1165,54),0,.8,(193,233,222),1,cv2.LINE_AA)
    cv2.line(img,(24,716),(1416,716),(37,56,65),4)
    cv2.line(img,(24,716),(round(24+1392*i/(length-1)),716),(134,217,209),4)
    return img

cmd=['ffmpeg','-nostdin','-loglevel','error','-n','-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}',
     '-framerate',str(fps),'-i','-','-an','-c:v','libx264','-threads','2','-preset','veryfast','-crf','15',
     '-pix_fmt','yuv420p','-movflags','+faststart',str(root/'compare.mp4')]
with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
    for i in range(length):
        img=frame(i)
        if i in (0,7,17,26,38,95): Image.fromarray(img).save(root/f'f{i:03d}.png')
        enc.stdin.write(img.tobytes())
    enc.stdin.close()
    if enc.wait(): raise RuntimeError('video encoding failed')
