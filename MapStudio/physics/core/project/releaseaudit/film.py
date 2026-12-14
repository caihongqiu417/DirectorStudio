"""Original-speed readback, one z-buffered view at a time. No intermediate frame files."""
from extract import Path,sys,np,zstd,hashlib,read_frame,load,need,digest,tempfile
from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
import subprocess

BG='#0d1723'
BOARD='#182535'
WHITE='#e6f1ff'
DIM='#afc3d8'
GOLD='#ffba6b'
AQUA='#60dcc6'
RED='#ff8873'
W,H=448,284

def normalized(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-20)

def render(meshes,center,sign):
    forward=normalized(np.array([.84*sign,.38,-.54*sign]))
    right=normalized(np.cross(forward,[0,1,0]))
    up=np.cross(right,forward)
    mat=np.array([right*1260,-up*1260,forward]).T
    image=np.full((W*H,3),[24,37,53],np.uint8)
    z=np.full(W*H,-np.inf)
    for k,mesh in enumerate(meshes):
        # Discard fully off-camera triangles before projection.
        visible=mesh.select((center-.32,center+.32),0.)
        if not len(visible):continue
        p=(mesh.tri[visible]-center)@mat+[W/2,H/2,0]
        lo=np.maximum(p[:,:,:2].min(1).astype(int),0)
        hi=np.minimum(p[:,:,:2].max(1).astype(int),[W-1,H-1])
        hit=np.flatnonzero(np.all(hi>=lo,axis=1))
        if not len(hit):continue
        p=p[hit]
        ids=visible[hit]
        lo=lo[hit]
        sizes=hi[hit]-lo+1
        n=np.prod(sizes,axis=1)
        ids3=np.repeat(np.arange(len(p)),n)
        count=np.arange(len(ids3))-np.repeat(np.cumsum(n)-n,n)
        y,x=np.divmod(count,sizes[ids3,0])
        x+=lo[ids3,0]
        y+=lo[ids3,1]
        origin=p[:,0]
        a,b=p[:,1]-origin,p[:,2]-origin
        den=a[:,0]*b[:,1]-a[:,1]*b[:,0]
        valid=np.abs(den)>1e-9
        det=np.where(valid,den,1)[ids3]
        dx=x+.5-origin[ids3,0]
        dy=y+.5-origin[ids3,1]
        s=(dx*b[ids3,1]-dy*b[ids3,0])/det
        t=(dy*a[ids3,0]-dx*a[ids3,1])/det
        mask=(s>=0)&(t>=0)&(s+t<=1)&valid[ids3]
        if not np.any(mask):continue
        tri=ids3[mask]
        index=(y*W+x)[mask]
        depth=origin[tri,2]+s[mask]*a[tri,2]+t[mask]*b[tri,2]
        np.maximum.at(z,index,depth)
        nearer=depth==z[index]
        q=mesh.tri[ids]
        normals=normalized(np.cross(q[:,1]-q[:,0],q[:,2]-q[:,0]))
        shade=.44+.54*np.abs(normals@normalized(forward+[0,.6,0]))
        palette=[[244,164,90],[251,193,147],[89,211,201],[94,223,210],[199,225,255]]
        colors=np.repeat([palette[k]],len(q),axis=0)
        if k==0:
            colors[['glove' in mesh.labels[i].lower() for i in ids]]=[183,120,80]
        image[index[nearer]]=(shade[:,None]*colors)[tri[nearer]]
    return Image.fromarray(image.reshape(H,W,3))

@lru_cache(None)
def font(size):return ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size)
def text(d,x,y,v,color=WHITE,size=17):d.text((x,y),v,font=font(size),fill=color)

def rig(d,frame,sign):
    def screen(pos):
        return (247+sign*177*pos['x'],375-173*(pos['y']+.08*sign*pos['z']))
    for actor,col in zip(frame['actors'],[GOLD,AQUA]):
        p={j['name']:screen(j['position']) for j in actor['joints']}
        for seq in [['Pelvis','Spine','Chest','Neck','Head']]+[
            [root]+[s+k for k in parts] for s in ['Left','Right'] for root,parts in [
                ('Chest',['Shoulder','UpperArm','Forearm','Hand']),('Pelvis',['Thigh','Shin','Foot','Toes'])]]:
            d.line([p[k] for k in seq],col,5,joint='curve')
        u,v=p['Head']
        d.ellipse((u-11,v-12,u+11,v+11),outline=col,width=3)

def view(k,t,records,world,meshes,center,sign):
    im=Image.new('RGB',(1408,712),BG)
    d=ImageDraw.Draw(im)
    a,b=[r['rows'][t] for r in records]
    text(d,20,11,['罗盘','青釉杯'][k]+'   /   交接落空与松手',WHITE,25)
    text(d,846,15,('正面' if sign>0 else '背面')+'    同机位     真实三角面     24 帧 / 秒',DIM,18)
    text(d,1280,10,f'F{t:02} / 51',AQUA,23)
    for i,label in enumerate(['退手版   ·   双人全身骨架','早期版   ·   递出手','退手版   ·   递出手']):
        x=16+i*464
        d.rounded_rectangle((x,54,x+W,430),10,fill=BOARD)
        text(d,x+14,63,label)
        if i==0:rig(d,world[t],sign)
        else:im.paste(render(meshes[i-1],center,sign),(x,95))
    text(d,30,392,'递出方',GOLD)
    text(d,145,392,'接收方',AQUA)
    for i,f in enumerate([a,b]):
        m=f['giver']
        msg=f"递出手最近 {m['mm']:.2f} mm" if 'mm' in m else '递出手距离至少 16 mm'
        text(d,492+i*464,392,msg,DIM)
        text(d,745+i*464,392,f"相交 {f['pairs']} 对",RED if f['pairs'] else AQUA)
    text(d,22,451,'退手版    递出手到道具的最近面间距',WHITE,21)
    text(d,530,452,'进入近触带 1.5 mm      离开 3 mm      超过 6 mm 截顶',DIM)
    state='持有时出现间隙' if b['holdGap'] else '已松开' if t>=records[1]['authoredRelease'] else '持有中'
    text(d,1164,449,state,RED if b['holdGap'] else AQUA,21)
    def x(tick):return 50+25.6*tick
    def y(value):return 624-20*min(6,value)
    for gap,color in [(0,'#365067'),(1.5,'#237974'),(3,'#976538'),(6,'#365067')]:
        d.line((x(0),y(gap),x(51),y(gap)),color,2)
        text(d,8,y(gap)-12,str(gap),DIM,14)
    coords=[(x(r['tick']),y(r['giver'].get('mm',7))) for r in records[1]['rows']]
    d.line(coords,WHITE,3)
    for f,point in zip(records[1]['rows'],coords):
        px,py=point
        if f['holdGap']:d.ellipse((px-5,py-5,px+5,py+5),fill=RED)
    d.line((x(t),495,x(t),627),AQUA,3)
    for j in [0,6,12,20,24,29,35,38,44,51]:text(d,x(j)-15,631,f'F{j}',DIM,15)
    text(d,21,668,'白线量实际表面，红点标记持有间隙。相交对数包括四手与道具、各手之间。只画整帧，帧间预测单列。',DIM,18)
    return im

def build(out,review,sign):
    key='front' if sign>0 else 'back'
    root=review.parents[1]
    args=['ffmpeg','-loglevel','error','-n','-nostdin','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s','1408x712','-r','24','-i','-','-an','-c:v','libx264','-threads','1','-crf','17',
          '-preset','veryfast','-pix_fmt','yuv420p','-movflags','+faststart',str(out/(key+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as writer:
        for k in [0,1]:
            tags=[f'{k}.early',f'{k}.retreat']
            records=[load(review/(n+'.summary.json')) for n in tags]
            captures=[load(review/(n+'.evidence.json')) for n in tags]
            binding=load(review/'binding.json')
            for n,c in zip(tags,captures):
                for name in ['summary','evidence']:
                    need(digest((review/(n+'.'+name+'.json')).read_bytes())==binding[n][name],'digest')
                need(c['fps']==24 and c['duration']==52,'timeline')
            paths=[root/c['source'] for c in captures]
            need(all(p.resolve().is_relative_to(root) for p in paths),'archive path')
            states=[load(p.parent/(p.name.split('.')[0]+'.states.json'))['states'] for p in paths]
            w=root/'retreat/world-1opy8km6'
            world=w/f'{k}.world.json'
            v=load(w/'verified.json')[k]
            need(v['world']==digest(world.read_bytes()) and v['copy']==captures[1]['copy'],'body binding')
            frames=load(world)['frames']
            hashes=[hashlib.sha256(),hashlib.sha256()]
            with paths[0].open('rb') as a,zstd.open(paths[1],'rb') as b:
                for t in range(52):
                    meshes=[]
                    for j,stream in enumerate([a,b]):
                        m,sha=read_frame(stream,t,hashes[j])
                        need(captures[j]['rows'][t]['geometry']==sha,'frame digest')
                        meshes.append(m)
                    center=np.mean([[s[t]['row']['hands'][0]['palm'][axis] for axis in 'xyz'] for s in states],axis=0)
                    pic=view(k,t,records,frames,meshes,center,sign)
                    writer.stdin.write(pic.tobytes())
                    if t in [12,36]:pic.save(out/f'{k}-{t}-{key}.png')
            need(all(c['vertices']==h.hexdigest() for c,h in zip(captures,hashes)),'vertices')
            print(key,k,flush=True)
    need(writer.returncode==0,'encoder')

if __name__=='__main__':
    review=Path(sys.argv[1]).resolve()
    out=Path(tempfile.mkdtemp(prefix='film-',dir=review.parent))
    print(out,flush=True)
    for sign in [1,-1]:build(out,review,sign)
