"""At a measured substep, compare a shaded view and a physical section through the knee."""
import sys
from pathlib import Path
import argparse
from types import SimpleNamespace
from probe import read,archive,sha,need,poses,GLB,rotation,np
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'legclearview'))
from replay import Raster,basis,Image,ImageDraw,font,FG,RED,MUTE,BG,MINT,PANEL,SKY,PEACH,AMBER,pigment


def capture(folder,take,t):
    metrics=read(folder/'report.json')
    need(sha(take)==metrics['source'],'工程不同')
    for key in ('actors','trace'):
        need(sha(folder/(key+'.json.gz'))==metrics[key],'测量摘要不符')
    data=archive(folder/'actors.json.gz')
    result,=[r for r in archive(folder/'trace.json.gz')if r['time']==t]
    project=read(take)
    specs={s['joint']:s for s in project['systems']['rigid']['proxies']}
    data['samples']=[s for s in data['samples']if s['time']==t]
    (step,v,j,skin),=poses(data)
    h=GLB(data['box'])
    origin=np.asarray(step['box']['position']);rot=rotation(step['box']['rotation'])
    world=h.vertices@rot.T+origin
    topology=np.concatenate((np.column_stack((h.faces,np.full(len(h.faces),2))),
        np.column_stack((skin.faces.astype(int)+len(world),[pigment(n) for n in skin.names[skin.group]])))).astype('<i4')
    clip=SimpleNamespace(floor=np.empty((0,3)),body=[[v]],box=np.asarray([world]),topology=topology,
                        after=[dict(joints=dict(zip(skin.bones,j)))])
    return SimpleNamespace(clip=clip,skin=skin,local=(v-origin)@rot,half=h.vertices.max(0),rot=rot,
                           origin=origin,result=result,specs=specs,step=step)


def lines_at(tris,x):
    d=tris[:,:,0]-x
    selected=tris[(d.min(1)<=0)&(d.max(1)>=0)]
    for tri in selected:
        pts=[]
        for start,end in zip(tri,np.roll(tri,-1,axis=0)):
            if start[0]==x:pts.append(start)
            elif (start[0]-x)*(end[0]-x)<0:pts.append(start+(end-start)*((x-start[0])/(end[0]-start[0])))
        if len(pts)==2:yield pts


def section(cap,x,width,height):
    K=2
    img=Image.new('RGB',(width*K,height*K),'#142231')
    draw=ImageDraw.Draw(img)
    half=cap.half
    cx,cy=width*.53,height*.46
    scale=height/.187
    def project(coord):return ((cx+scale*(coord[2]-half[2]))*K,(cy-scale*(coord[1]-half[1]))*K)
    draw.rectangle((0,cy*K,cx*K,height*K),fill='#664632')
    draw.line(((0,cy*K),(cx*K,cy*K),(cx*K,height*K)),fill='#edb163',width=2*K)
    for name,col in [('RightThigh',PEACH),('RightShin',SKY)]:
        spec=cap.specs[name]
        rig=cap.step['proxies'][name]['actual']
        rot=rotation(rig['rotation'])
        for sphere in spec['shapes']:
            loc=(np.asarray(sphere['offset'])@rot.T+rig['position']-cap.origin)@cap.rot
            q=sphere['radius']**2-(loc[0]-x)**2
            if q<=0:continue
            u,v=project(loc);r=q**.5*scale*K
            draw.ellipse((u-r,v-r,u+r,v+r),outline='#62b28f',width=K)
        tris=cap.local[cap.skin.faces[cap.skin.by_group[name]]]
        for p,q in lines_at(tris,x):
            draw.line((project(p),project(q)),fill=col,width=3*K)
    for name in ('RightShin','RightThigh'):
        crossing=cap.result['sides'][name]
        if 'pointLocal' not in crossing or abs(crossing['pointLocal'][0]-x)>1.e-6:continue
        u,v=project(crossing['pointLocal'])
        draw.line(((u,cy*K),(u,v),(cx*K,v)),fill='#ff537a',width=2*K)
        draw.ellipse((u-5*K,v-5*K,u+5*K,v+5*K),fill='#ff537a',outline='#ffecf6',width=K)
    y=(height-19)*K
    draw.line(((15*K,y),(15*K+.02*scale*K,y)),fill=FG,width=2*K)
    draw.text(((25+.02*scale)*K,y),'20 mm',font=font(14*K),fill=FG,anchor='lm')
    return img.resize((width,height),Image.Resampling.LANCZOS)


def render(path,t,items):
    clips=[capture(folder,take,t) for _,take,folder in items]
    anchor=clips[0].result['sides']['RightShin']
    point=anchor['pointLocal']
    C=512;H=1024;W=16+(C+16)*len(items)
    out=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(out)
    def text(x,y,s,n=17,c=FG,align='lm'):d.text((x,y),s,font=font(n),fill=c,anchor=align)
    text(16,28,'F%g  ·  半帧查验'%t,25)
    text(W-16,28,'192 Hz 刚体实测  /  GLB 骨骼插值  /  毫米',17,MUTE,'rm')
    text(16,66,'浅蓝  右小腿',17,SKY)
    text(165,66,'橙红  右大腿',17,PEACH)
    text(316,66,'绿色  受阻后的碰撞球',17,MINT)
    text(531,66,'红点  原排练最深处',17,RED)
    text(W-16,66,'剖面取箱内横向坐标 X = %.2f mm'%(point[0]*1000),16,MUTE,'rm')
    cam=(basis([-.92,.30,-.5]),np.array(anchor['pointXYZ']),305/.53)
    for i,((title,_,_),cap)in enumerate(zip(items,clips)):
        x=16+(C+16)*i
        text(x,107,title,20,FG if not i else MINT)
        painter=Raster(cap.clip)
        try:out.paste(painter.paint(0,0,cam,C,304),(x,134))
        finally:painter.close()
        out.paste(section(cap,point[0],C,320),(x,445))
        d.rectangle((x,773,x+C-1,963),fill=PANEL)
        text(x+14,794,'此刻整面实测',15,MUTE)
        text(x+326,794,'右小腿',16,SKY,'rm')
        text(x+C-18,794,'右大腿',16,PEACH,'rm')
        for k,label in enumerate(('蒙皮入箱深度','膝端偏离骨点','碰撞球距箱面','子步冲量  N·s')):
            text(x+14,829+34*k,label,17)
        for end,name in ((326,'RightShin'),(C-18,'RightThigh')):
            b=cap.result['sides'][name]
            for row,val in enumerate((max(0,-b['gapMM']),b['actual']['kneeMM'],b['actual']['gapMM'],b['impulseNs'])):
                text(x+end,829+34*row,('%.3f'if row==3 else '%.2f')%val,18,RED if not row and val>0 else FG,'rm')
    text(16,991,'上排同一世界机位。下排沿箱体上棱切开，棕色是箱内。整面深度可发生在剖面外。',17,MUTE)
    path.parent.mkdir(exist_ok=True,parents=True)
    need(not path.exists(),'同名剖面已存在')
    out.save(path)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('target',type=Path)
    p.add_argument('cases',nargs='+')
    args=p.parse_args()
    need(len(args.cases)%3==0 and len(args.cases)>=6,'需要至少两组标题、工程、采样')
    render(args.target,129.5,[(title,Path(take),Path(folder))for title,take,folder in zip(
        args.cases[::3],args.cases[1::3],args.cases[2::3])])
