"""Fixed orthographic CPU review of loaded terrain triangles and solved points."""
import json
import math
import subprocess
import sys
from pathlib import Path
from functools import lru_cache
import cv2
import numpy as np
from PIL import Image,ImageDraw,ImageFont
cv2.setNumThreads(1)
cv2.ocl.setUseOpenCL(False)

root=Path(sys.argv[1])
def read(name):return json.loads((root/(name+'.json')).read_text(encoding='utf-8-sig'))
source=read('ground')
debug=source['debug']
tri=np.array([t['points'] for t in source['triangles']])
takes={k:read(k) for k in ('original','moved')}
joints=[f[k] for take in takes.values() for f in take['frames'] for k in ('before','after')]
fps=24
W,H=1536,1056
w,h=1074,439
cw,ch=393,232
left=(250,186,86)
right=(102,223,220)
white=(229,239,245)
muted=(163,186,204)
sides=(('Left',left),('Right',right))
pads={'Foot':.045,'Toes':.020}
legs=[side+pad for side,_ in sides for pad in pads]

# A shared camera basis for both versions and both paths. Depth increases
# toward the camera. For a close-up, pan a fixed-size crop of the same view.
yaw,elevation=np.deg2rad([18,10])
cy,sy=math.cos(yaw),math.sin(yaw)
ce,se=math.cos(elevation),math.sin(elevation)
R=np.array([[cy,0,-sy],[sy*se,-ce,cy*se],[sy*ce,se,cy*ce]])
def project(p):return np.asarray(p)@R.T
allp=project([p for j in joints for p in j.values()])
origin=(allp.min(axis=0)+allp.max(axis=0))/2
scale=min((w-116)/np.ptp(allp[:,0]),(h-108)/np.ptp(allp[:,1]))
# Project from sole centres to the actual sampled XZ triangle. Witness
# indices are kept for independent comparisons with scene.surfaceQuery.
def bary(p,t):
    a,b,c=t[...,0,:],t[...,1,:],t[...,2,:]
    u,v=b-a,c-a
    x,y=p[0]-a[...,0],p[1]-a[...,1]
    det=u[...,0]*v[...,1]-u[...,1]*v[...,0]
    with np.errstate(invalid='ignore',divide='ignore'):
        wb=(x*v[...,1]-y*v[...,0])/det
        wc=(y*u[...,0]-x*u[...,1])/det
    return 1-wb-wc,wb,wc

xz=tri[:,:,[0,2]]
def gap(p,r):
    a,b,c=bary((p[0],p[2]),xz)
    ok=(a>=-1e-9)&(b>=-1e-9)&(c>=-1e-9)
    if not np.any(ok):raise ValueError('No terrain beneath pad')
    heights=np.where(ok,a*tri[:,0,1]+b*tri[:,1,1]+c*tri[:,2,1],-np.inf)
    face=int(np.argmax(heights))
    y=float(heights[face])
    return {'mm':(p[1]-r-y)*1000,'y':y,'face':source['triangles'][face]['face']}

class World:
    def __init__(self,width,height,px):
        self.w=width
        self.h=height
        self.px=px
        self.off=np.array([width/2,height/2])-origin[:2]*px
        self.depth=np.full((height,width),-np.inf,np.float32)
        self.image=np.empty((height,width,3),np.uint8)
        self.image[:]=np.linspace([16,32,50],[37,60,75],height)[:,None,:]
        for y in np.arange(.0,2,.25):
            p=project([2,y,-46.5])
            v=round(self.off[1]+p[1]*px)
            if 0<v<height:self.image[v]+=4
        for points in tri:
            pts=project(points)
            xy=pts[:,:2]*px+self.off
            x0,y0=np.maximum(0,np.floor(xy.min(axis=0)).astype(int))
            x1,y1=np.minimum([width,height],np.ceil(xy.max(axis=0)).astype(int)+1)
            if x0>=x1 or y0>=y1:continue
            jj,ii=np.ogrid[y0:y1,x0:x1]
            a,b,c=bary((ii,jj),xy)
            d=a*pts[0,2]+b*pts[1,2]+c*pts[2,2]
            zbuf=self.depth[y0:y1,x0:x1]
            mask=(a>=-1e-7)&(b>=-1e-7)&(c>=-1e-7)&(d>zbuf)
            zbuf[mask]=d[mask]
            normal=np.cross(points[1]-points[0],points[2]-points[0])
            normal/=np.linalg.norm(normal)
            dirlight=np.abs(normal@[-.55,.72,.4])
            shade=.60+.48*dirlight+.08*(d-origin[2])
            wire=np.minimum(np.minimum(a,b),c)
            shade+=.30*np.clip(1-35*wire,0,1)
            patch=self.image[y0:y1,x0:x1]
            patch[mask]=np.clip(shade[mask,None]*[57,105,102],0,255).astype(np.uint8)
    def crop(self,center,width,height):
        uv=project(center)[:2]*self.px+self.off if center is not None else [self.w/2,self.h/2]
        x,y=np.rint(np.clip(np.asarray(uv)-[width/2,height/2],0,[self.w-width,self.h-height])).astype(int)
        return self.image[y:y+height,x:x+width].copy(),self.depth[y:y+height,x:x+width],self.off-[x,y]

main=World(w,h,scale)
span=max(np.ptp(project([j[k] for k in legs])[:,0]) for j in joints)
detailScale=min(344,(cw-42)/span)
detail=World(round(np.ptp(allp[:,0])*detailScale)+2*cw,round(np.ptp(allp[:,1])*detailScale)+ch,detailScale)
parts=[('Pelvis','Chest',.046,white),('Chest','Neck',.033,white),('Neck','Head',.024,white),
       ('LeftThigh','RightThigh',.024,white),('LeftUpperArm','RightUpperArm',.027,white),
       ('Head','Head',.092,white)]
for s,col in sides:
    for a,b,r in [('Thigh','Shin',.031),('Shin','Foot',.023),('Foot','Toes',.017),
                  ('UpperArm','Forearm',.022),('Forearm','Hand',.016)]:
        parts.append((s+a,s+b,r,col))
    for k,r in [('Shin',.036),('Hand',.032),('Foot',.045),('Toes',.020)]:
        parts.append((s+k,s+k,r,col))

def body(world,j,center,width,height,metrics):
    canvas,ground,offset=world.crop(center,width,height)
    zbuf=np.full(ground.shape,-np.inf,dtype=np.float32)
    pts={k:project(p) for k,p in j.items()}
    px=world.px
    for first,last,radius,color in parts:
        if first not in j or last not in j:continue
        s,e=pts[first],pts[last]
        a,b=s[:2]*px+offset,e[:2]*px+offset
        r=radius*px
        x0,y0=np.maximum(0,np.floor(np.minimum(a,b)-r-1).astype(int))
        x1,y1=np.minimum([width,height],np.ceil(np.maximum(a,b)+r+2).astype(int))
        if x1<=x0 or y1<=y0:continue
        y,x=np.ogrid[y0:y1,x0:x1]
        ex,ey=b-a
        t=np.clip(((x-a[0])*ex+(y-a[1])*ey)/max(ex*ex+ey*ey,1e-10),0,1)
        dx,dy=x-a[0]-t*ex,y-a[1]-t*ey
        d=np.sqrt(dx*dx+dy*dy)
        cap=np.sqrt(np.maximum(0,r*r-d*d))
        z=s[2]+(e[2]-s[2])*t+cap/px
        old=zbuf[y0:y1,x0:x1]
        mask=(d<r+.5)&(z>old)
        if not mask.any():continue
        old[mask]=z[mask]
        tile=canvas[y0:y1,x0:x1]
        under=z<ground[y0:y1,x0:x1]
        alpha=np.minimum(1,r+.5-d)*np.where(under,.36,1.)
        shade=np.clip(.84+.22*cap/r-.13*dy/r-.08*dx/r,.55,1.12)
        rgb=shade[mask,None]*color
        tile[mask]=np.clip(tile[mask]*(1-alpha[mask,None])+rgb*alpha[mask,None],0,255)
    for k,m in metrics.items():
        p=j[k]
        a=project([p[0],p[1]-pads['Foot' if k.endswith('Foot') else 'Toes'],p[2]])[:2]*px+offset
        b=project([p[0],m['y'],p[2]])[:2]*px+offset
        a,b=tuple(np.rint(a).astype(int)),tuple(np.rint(b).astype(int))
        color=(241,246,254) if m['mm']>=0 else (255,116,118)
        if abs(m['mm'])>2:cv2.line(canvas,a,b,color,1,cv2.LINE_AA)
        cv2.line(canvas,(b[0]-4,b[1]),(b[0]+4,b[1]),color,2,cv2.LINE_AA)
    return canvas

@lru_cache(None)
def font(size,bold=False):
    return ImageFont.truetype('C:/Windows/Fonts/'+('msyhbd.ttc' if bold else 'msyh.ttc'),size)

def frame(f,name,n):
    im=Image.new('RGB',(W,H),'#0a1521')
    d=ImageDraw.Draw(im)
    def text(x,y,s,c=white,size=18,bold=False,anchor='lm'):
        d.text((x,y),str(s),font=font(size,bold),fill=c,anchor=anchor)
    label='原走位' if name=='original' else '换位后'
    text(24,36,'浅滩步行   /   '+label,white,29,True)
    text(405,37,'试拍 · 上下同一骨架' if debug else '同机位贴坡复核',muted,19)
    text(824,36,'左侧肢体',left,18,True)
    text(936,36,'右侧肢体',right,18,True)
    text(W-24,36,f"第 {f['tick']:03d} 帧   /   {n} 帧     24 fps",white,22,True,'rm')
    panels=['before','after']
    shared=np.array([j for k in panels for j in [f[k][p] for p in legs]]).mean(axis=0)
    shared[1]=.025
    stats={}
    for row,k in enumerate(panels):
        top=74+row*(h+16)
        j=f[k]
        m={side+pad:gap(j[side+pad],r) for side,_ in sides for pad,r in pads.items()}
        stats[k]=m
        im.paste(Image.fromarray(body(main,j,None,w,h,m)),(24,top))
        im.paste(Image.fromarray(body(detail,j,shared,cw,ch,m)),(1119,top))
        d.rounded_rectangle((40,top+15,169,top+54),7,fill='#0a1928')
        text(104,top+34,['贴坡前','对照' if debug else '贴坡后'][row],white if row==0 else right,21,True,'mm')
        x=1119
        d.rectangle((x,top+ch,W-24,top+h-1),fill='#142538')
        text(x+15,top+ch+25,'足底到地形的垂直距离',white,18,True)
        text(W-43,top+ch+25,'毫米',muted,16,False,'rm')
        text(x+187,top+ch+69,'脚跟',muted,17,False,'mm')
        text(x+315,top+ch+69,'脚尖',muted,17,False,'mm')
        for i,(s,c) in enumerate(sides):
            y=top+ch+112+i*51
            d.line((x+14,y-23,W-39,y-23),fill='#30465b')
            text(x+19,y,['左脚','右脚'][i],c,19,True)
            for num,pad in enumerate(pads):
                v=m[s+pad]['mm']
                text(x+187+128*num,y,f'{v:+.1f}' if abs(v)>.05 else '0.0',
                     (255,151,145) if v<-.05 else white,21,True,'mm')
    d.line((24,986,W-24,986),fill='#324860',width=4)
    d.line((24,986,24+round((W-48)*(f['tick']+1)/n),986),fill=right,width=4)
    text(24,1019,'正值表示离地，负值表示低于地形。半透明部分被地面挡住。',muted,17)
    text(W-24,1019,'实测地形三角面    /    脚跟半径 45 毫米    /    脚尖半径 20 毫米',muted,17,False,'rm')
    return im,stats

for name,take in takes.items():
    rows=take['frames']
    snapshots={0,40,80,112,122,123}
    if debug:
        for i in snapshots:
            im,_=frame(rows[i],name,len(rows))
            im.save(root/f'{name}-{i:03d}.png')
        continue
    cmd=['ffmpeg','-nostdin','-loglevel','error','-n','-f','rawvideo','-pix_fmt','rgb24',
         '-s',f'{W}x{H}','-framerate',str(fps),'-i','-','-an','-c:v','libx264','-threads','1',
         '-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',str(root/f'{name}.mp4')]
    data=[]
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
        for f in rows:
            im,stats=frame(f,name,len(rows))
            data.append({'tick':f['tick'],**stats})
            if f['tick'] in snapshots:im.save(root/f"{name}-{f['tick']:03d}.png")
            enc.stdin.write(im.tobytes())
        enc.stdin.close()
        if enc.wait():raise RuntimeError('视频输出失败')
    (root/f'{name}.gaps.json').write_text(json.dumps(data),encoding='utf8')
print('triangles',len(tri),'full px/m',scale,'detail px/m',detailScale)
