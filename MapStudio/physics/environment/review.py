"""CPU-only camera and playblast from recorded environment grids and the exact submitted world poses."""
import os, json, math, sys, subprocess
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
cv.ocl.setUseOpenCL(False)
root=Path(os.environ["MAP_DIST"])
name,view=sys.argv[1:3]
project=json.loads((root/(name+'.json')).read_text())
W,H=960,540
fps=project['fps']
radius=project['props'][0]['radius']
pool=next(g for g in project['system']['surfaces'] if g['kind']=='water')
stem=next(g['height'] for g in project['system']['surfaces'] if g['kind']=='grass')
soles={(g['actor'],g['joint']):g['radius'] for g in project['system']['probes'] if 'actor' in g}
font=cv.FONT_HERSHEY_SIMPLEX

def col(s):
    return tuple(bytes.fromhex(s)[::-1])

def text(s,x,y,c="e5ece9",scale=.45,thick=1):
    cv.putText(im,s,(x,y),font,scale,col(c),thick,cv.LINE_AA)

def p(v):
    x,y,z=v
    return (round(480+zoom*(co*x-si*z)),round(334+zoom*(pitch*(si*x+co*z)-up*y)))

def line(a,b,c,w=1):
    cv.line(im,p(a),p(b),col(c),w,cv.LINE_AA)

def poly(pts,c):
    cv.fillConvexPoly(im,np.array([p(v) for v in pts],np.int32),col(c),cv.LINE_AA)

def disc(v,r,c):
    cv.circle(im,p(v),max(1,round(zoom*r)),col(c),-1,cv.LINE_AA)

def tint(base,light):
    return np.clip(np.array(col(base))[None,None,:]+light[:,:,None],0,255).astype(np.uint8)

def plane(g):
    kind=g['kind']
    l,b,r,t=g['bounds']
    y=g['y']
    points=[p(v) for v in [(l,y,b),(r,y,b),(r,y,t),(l,y,t)]]
    shape=(g['nz'],g['nx'])
    j,i=np.indices(shape)
    grain=np.sin(i*17.21+j*53.7)*3
    if kind=='water':
        h=np.array(g['height']).reshape(shape)
        gz,gx=np.gradient(h,g['dz'],g['dx'])
        light=grain+np.clip(1950*h-440*gz+260*gx,-65,103)
        tile=tint('398998',light)
    elif kind=='soil':
        h=np.array(g['depression']).reshape(shape)
        gz,gx=np.gradient(h,g['dz'],g['dx'])
        tile=tint('bf8860',grain*3-5200*h+100*gz-46*gx)
    else:
        tile=tint('657746',grain*2)
    src=np.float32([[0,0],[shape[1]-1,0],[shape[1]-1,shape[0]-1],[0,shape[0]-1]])
    box=np.float32(points)
    a,b0,w,h=cv.boundingRect(box)
    M=cv.getPerspectiveTransform(src,box-[np.float32(a),np.float32(b0)])
    dst=cv.warpPerspective(tile,M,(w,h),borderMode=cv.BORDER_REPLICATE)
    mask=np.zeros((h,w),np.uint8)
    cv.fillConvexPoly(mask,np.int32(box)-(a,b0),255)
    x0,x1=max(a,0),min(a+w,W)
    y0,y1=max(b0,0),min(b0+h,H)
    if x1>x0 and y1>y0:
        sl=np.s_[y0-b0:y1-b0,x0-a:x1-a]
        cv.copyTo(dst[sl],mask[sl],im[y0:y1,x0:x1])

def reeds(g):
    l,b,r,t=g['bounds']
    for k,(u,v) in enumerate(scatter):
        x,z=l+u*(r-l),b+v*(t-b)
        n=round(u*(g['nx']-1))+round(v*(g['nz']-1))*g['nx']
        dx=g['bendX'][n]; dz=g['bendZ'][n]
        height=math.sqrt(max(.001,stem**2-dx**2-dz**2))*(.72+.28*(k%5)/4)
        c=('859943','a8b660','829f55','b0bb62')[k%4]
        line((x,0,z),(x+dx+.04*math.cos(k),height,z+dz),c,2)
        line((x,0,z),(x+dx-.06,height*.67,z+dz),'738839',1)

def human(actor,index):
    j=actor['joints']
    shirt=('dc6040','437bb2')[index]
    dark=('963a30','25496d')[index]
    sides=['Left','Right']
    sides.sort(key=lambda a:si*j[a+'Thigh'][0]+co*j[a+'Thigh'][2])
    for s in sides:
        f=j[s+'Foot']
        cv.ellipse(im,p([f[0],0,f[2]]),(16,5),0,0,360,col('344549'),-1,cv.LINE_AA)
    def bone(a,b,r,c):
        line(j[a],j[b],c,round(zoom*r*2))
        disc(j[b],r,c)
    def arm(s):
        bone(s+'UpperArm',s+'Forearm',.059,dark)
        bone(s+'Forearm',s+'Hand',.046,shirt)
        disc(j[s+'Hand'],.058,'edc6a4')
    arm(sides[0])
    for s in sides:
        bone(s+'Thigh',s+'Shin',.081,'263743')
        bone(s+'Shin',s+'Foot',.061,'354e5c')
        sole=soles.get((actor['id'],s+'Foot'),.067)
        bone(s+'Foot',s+'Toes',sole,'1d2d3c')
        foot=j[s+'Foot']
        l,b,r,t=pool['bounds']
        if l<foot[0]<r and b<foot[2]<t and foot[1]<pool['y']:
            bone(s+'Foot',s+'Toes',sole,'286175')
    bone('Pelvis','Chest',.141,dark)
    bone('Chest','Head',.064,'ecc1a0')
    bone('LeftUpperArm','RightUpperArm',.084,shirt)
    bone('Pelvis','Chest',.12,shirt)
    arm(sides[1])
    head=j['Head']
    disc(head,.123,'edc6a4')
    disc([head[0],head[1]+.055,head[2]],.107,'263440')
    disc([head[0],head[1]+.09,head[2]],.072,dark)

def marker(v,wet):
    disc(v,radius+.009,'6a4b34')
    disc(v,radius,'f8bf41')
    x,y=p(v)
    cv.circle(im,(x-3,y-4),3,col('fff1ac'),-1,cv.LINE_AA)
    if wet:
        cv.ellipse(im,p((v[0],pool['y'],v[2])),(13,5),0,0,180,col('cdf2e1'),2,cv.LINE_AA)

def render(record):
    global im,co,si,zoom,pitch,up
    frame=record['frame']; tick=frame['tick']
    u=tick/(project['frames']-1)
    angle=-.31 if view=='fixed' else math.pi+.29*math.sin((u-.5)*2.8)
    co,si=math.cos(angle),math.sin(angle)
    zoom=112 if view=='fixed' else 103+6*math.sin(u*math.pi)
    pitch=.49 if view=='fixed' else .36+.16*math.sin(u*math.pi)
    up=math.sqrt(1-pitch**2)
    im=np.full((H,W,3),col('172730'),np.uint8)
    for i in range(-12,13):
        line((i/2,0,-3),(i/2,0,3),'223741')
        line((-6,0,i/2),(6,0,i/2),'223741')
    poly([(-3.35,0,-1.65),(3.35,0,-1.65),(3.35,0,1.62),(-3.35,0,1.62)],'4f6766')
    for i in range(-6,7):
        line((i/2,0,-1.65),(i/2,0,1.62),'58706e')
    for g in record['surfaces']:
        plane(g)
    grass=next(g for g in record['surfaces'] if g['kind']=='grass')
    reeds(grass)
    wet=next((c['fraction'] for c in record['contacts'] if 'body' in c and 'fraction' in c),0)
    cast=frame['actors']
    if co>0:
        human(cast[1],1)
        marker(frame['bodies'][0]['position'],wet)
        human(cast[0],0)
    else:
        human(cast[0],0)
        human(cast[1],1)
        marker(frame['bodies'][0]['position'],wet)
    cv.rectangle(im,(0,0),(W,59),col('101e26'),-1)
    text("FORD    /    "+name.upper(),24,36,'f2e6cd',.62,2)
    text("01   FULL BODY" if view=='fixed' else "02   REVERSE ARC",443,36,'a5c6c8',.46)
    text("F %03d   /   %d fps   /   %.2f s"%(tick,fps,frame['time']),714,36)
    cv.rectangle(im,(0,463),(W,H),col('101e26'),-1)
    peak={g['kind']:g['peak'] for g in record['surfaces']}
    bars=[('STEM',peak['grass']*1000,340,'aabb63'),('WAVE',peak['water']*1000,22,'68d1de'),
          ('SOIL',peak['soil']*1000,23,'d39a6d'),('BALL',wet*100,100,'f8bf41')]
    for k,(label,value,limit,c) in enumerate(bars):
        x=26+k*233
        text(label,x,496,c,.48,1)
        text('%5.1f '%value+('mm' if k<3 else '%'),x+92,496)
        cv.line(im,(x,513),(x+190,513),col('344851'),5)
        if value>0:
            cv.line(im,(x,513),(x+round(190*min(value/limit,1)),513),col(c),5)
    return im

scatter=np.random.default_rng(37).random((540,2))
movie=root/(name+'-'+view+'.mp4')
cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-threads','1','-filter_threads','1',
     '-f','rawvideo','-pix_fmt','bgr24','-s',f'{W}x{H}','-r',str(fps),'-i','-',
     '-an','-c:v','libx264','-threads','1','-crf','17','-preset','veryfast','-pix_fmt','yuv420p',str(movie)]
with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc, (root/(name+'.ndjson')).open() as stream:
    for line_data in stream:
        enc.stdin.write(render(json.loads(line_data)).tobytes())
    enc.stdin.close()
    if enc.wait(): raise RuntimeError('encoder failed')
print(movie)
