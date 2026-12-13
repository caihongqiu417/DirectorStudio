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
frames=len(project['frames']) if isinstance(project['frames'],list) else project['frames']
radius=project['props'][0]['radius'] if project.get('props') else 0
system=project.get('system') or project['systems']['environment']
pool=next((g for g in system.get('surfaces',[]) if g['kind']=='water'),None)
stem=next((g['height'] for g in system.get('surfaces',[]) if g['kind']=='grass'),0)
soles={(g['actor'],g['joint']):g['radius'] for g in system['probes'] if 'actor' in g}
font=cv.FONT_HERSHEY_SIMPLEX

def col(s):
    return tuple(bytes.fromhex(s)[::-1])

def text(s,x,y,c="e5ece9",scale=.45,thick=1):
    cv.putText(im,s,(x,y),font,scale,col(c),thick,cv.LINE_AA)

def p(v):
    x,y,z=v
    if view=='table':
        return (round(250+zoom*x),round(408+zoom*(pitch*z-up*y)))
    horizon=317 if 'zones' in system else 334
    return (round(480+zoom*(co*x-si*z)),round(horizon+zoom*(pitch*(si*x+co*z)-up*y)))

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
    if view=='table': sides.sort(key=lambda a:j[a+'Hand'][2])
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
        if not pool: continue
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

def responses(record):
    for zone,spec in zip(record.get('zones',[]),system.get('zones',[])):
        x,y,z=spec['center']
        w,_,d=[v*.5 for v in spec['size']]
        c='f9bb47' if zone['active'] else '75938b'
        poly([(x-w,y,z-d),(x+w,y,z-d),(x+w,y,z+d),(x-w,y,z+d)],c)
        root=np.array([x+w+.14,0,z-d])
        end=root+zone['offset']+[0,.16,0]
        line(root,end,'283642',9)
        line(root,end,c,4)
        disc(end,.058,c)
    for m in record.get('transfer',{}).get('marks',[]):
        if m['amount']<.01: continue
        c='20291c' if m['medium']=='mud' else '267b95'
        line(m['position'],m['end'],c,max(1,round(zoom*m['radius']*math.sqrt(m['amount'])*2.5)))
    for item in record.get('flex',{}).get('elements',[]):
        anchor=item['anchor']
        hung=anchor[1]>.5
        if hung:
            x,y,z=anchor
            line((x,0,z-.87),(x,y+.32,z-.87),'374b52',5)
            line((x,y+.32,z-.87),(x,y+.32,z),'a58b67',4)
            line((x,y+.32,z),anchor,'e5c480',2)
        for a,b in zip(item['points'],item['points'][1:]):
            line(a,b,'f0cf82' if hung else 'dce375',4)
        disc(item['tip'],.055,'ffb13f' if hung else 'e0de74')

def particles(record):
    for q in record.get('spray',{}).get('particles',[]):
        c={'droplet':'dbffff','dust':'f0d49b','debris':'d7e26d'}[q['type']]
        disc(q['position'],q['radius']*q['opacity'],c)

def table(record):
    global im,co,si,zoom,pitch,up
    im=np.full((H,W,3),col('172730'),np.uint8)
    zoom,co,si,pitch=188,1,0,.48
    up=math.sqrt(1-pitch*pitch)
    tick=record['frame']['tick']
    actors=record['frame']['actors']
    state=record['zones'][0]
    transfer=record['transfer']
    amount=sum(v['amount'] for v in transfer['carried'])
    cv.rectangle(im,(0,0),(W,58),col('101e26'),-1)
    text('ATELIER   /   '+name.upper(),24,37,'f2e6cd',.65,2)
    text('01   FULL BODY            02   OVERHEAD',355,35)
    text('F %03d    /    %d fps'%(tick,fps),776,35)
    for i in range(-4,5):
        line((i*.25,0,-.82),(i*.25,0,.48),'223741')
    for k,actor in enumerate(actors): human(actor,k)
    for x in [-.87,.87]: line((x,0,.23),(x,.88,.23),'846348',12)
    poly([(-1,.88,-.18),(1,.88,-.18),(1,.88,.26),(-1,.88,.26)],'926f54')
    line((-1,.865,.26),(1,.865,.26),'674237',9)
    def plan(x,z): return (round(731+212*x),round(227+212*z))
    cv.rectangle(im,(493,98),(935,410),col('213742'),-1)
    text('CONTACT SURFACES',513,130,'c3d4d1',.5,1)
    cv.rectangle(im,plan(-1,-.18),plan(.88,.26),col('926f54'),-1)
    for g,c in zip(system['transfer']['receivers'],project['preview']['colors']):
        l,b,r,t=g['bounds']
        poly([(l,.88,b),(r,.88,b),(r,.88,t),(l,.88,t)],c)
        cv.rectangle(im,plan(l,b),plan(r,t),col(c),-1)
        text(g['id'].upper(),plan(l,0)[0],179,'efdca6',.39)
    for m in transfer['marks']:
        x,_,z=m['position']
        shade='b13535' if m['amount']>.35 else 'd77e66'
        cv.ellipse(im,p(m['position']),(11,5),0,0,360,col(shade),-1,cv.LINE_AA)
        cv.circle(im,plan(x,z),12,col(shade),-1,cv.LINE_AA)
    for i,probe in enumerate(system['probes']):
        j=actors[i]['joints']
        hand=j[probe['joint']]
        x,y,z=hand
        color=['dc6040','437bb2'][i]
        line(j[probe['joint'].replace('Hand','Forearm')],hand,color,15)
        disc(hand,.06,'edc6a4')
        color=['80252e','224787'][i]
        cv.circle(im,plan(x,z),14,col('e8e0cb'),4,cv.LINE_AA)
        cv.circle(im,plan(x,z),13,col(color),2,cv.LINE_AA)
        if y<=.949: cv.circle(im,plan(x,z),6,col(color),-1,cv.LINE_AA)
        text('GAP  %3d mm'%round(1000*(y-.94)),519+i*211,317,'f3c8b4' if i==0 else 'b6d6f1',.47)
    c='f4bd5e' if state['active'] else '8aa0a4'
    text('SHARED PRESS',517,377,c,.51,1)
    text('ON' if state['active'] else 'OFF',840,377,c,.65,2)
    cv.circle(im,(899,371),10,col(c),-1)
    cv.rectangle(im,(0,448),(W,H),col('101e26'),-1)
    text('PIGMENT   %2d %%'%round(amount*100),28,481,'f5dfc2',.56)
    cv.line(im,(29,506),(342,506),col('344851'),7)
    if amount>0: cv.line(im,(29,506),(29+round(313*amount),506),col('db624a'),7)
    text('MARKS    %d'%len(transfer['marks']),450,494,'f5dfc2',.56)
    text('CONTACTS    %d / 2'%state['sources'],673,494,'a8c8d1',.56)
    return im

def render(record):
    global im,co,si,zoom,pitch,up
    if view=='table': return table(record)
    frame=record['frame']; tick=frame['tick']
    u=tick/max(1,frames-1)
    angle=-.31 if view=='fixed' else math.pi+.29*math.sin((u-.5)*2.8)
    co,si=math.cos(angle),math.sin(angle)
    zoom=112 if view=='fixed' else 103+6*math.sin(u*math.pi)
    if 'zones' in record: zoom*=.94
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
    responses(record)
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
    particles(record)
    if 'zones' in record:
        cv.rectangle(im,(0,433),(W,463),col('1b3039'),-1)
        status='MARKS  %02d      PARTICLES  %02d       FLEX  %03d mm       PAD  %s'%(
            len(record['transfer']['marks']),len(record['spray']['particles']),
            1000*max(e['offset'] for e in record['flex']['elements']),
            'ON' if record['zones'][0]['active'] else 'OFF')
        text(status,25,454,'efdaac',.49)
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
