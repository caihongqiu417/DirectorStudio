"""Create three measured panels with a shared fixed orthographic camera."""
import os,itertools,time
from functools import lru_cache
from scipy.spatial.transform import Rotation
from PIL import Image,ImageDraw,ImageFont
from evidence import (sys,Path,HERE,read,save,sha,need,source,np,struct,subprocess,compile_cs,DOTNET,VERSIONS)
W,H=456,440
WIDTH,HEIGHT=1440,800
VIEWS={'front':'固定全身','close':'接触近景','back':'反面全身'}
INK='#eff6ff'
DIM='#aec3d4'
TEAL='#6ce7ca'
AMBER='#ffbf6a'
RED='#ff8886'
BG='#0a131f'
PANEL='#142335'

def normal(x):return x/np.linalg.norm(x)
def real(x):return np.asarray(x,dtype='<f4').tobytes()
def shape(count,faces,types,uv=None):
    tri=np.asarray(faces,dtype='<i4').reshape(-1,3)
    need(tri.min()>=0 and tri.max()<count and len(types)==len(tri),'topology')
    return struct.pack('<ii',count,len(tri))+tri.tobytes()+bytes(types)+(bytes(8*count)if uv is None else real(uv))

def scenery(take,rep):
    scene=take['systems']['scene']['scene']
    pts=[];tri=[];colors=[]
    def append(x,faces,kind):
        ind=np.asarray(faces).reshape(-1,3)
        tri.extend(ind+len(pts));pts.extend(x);colors.extend([kind]*len(ind))
    for body in scene['bodies']:
        q=Rotation.from_quat(body['rotation'])
        transform=lambda v:q.apply(v*body['scale'])+body['position']
        if body['kind']=='terrain':
            for mesh in scene['meshes'][body['geometry']]['primitives']:
                append(transform(np.array(mesh['positions']).reshape(-1,3)),mesh['indices'],0)
        if body['id']in [rep['request']['support']['body'],'trial-mast']:
            for box in body['proxies']:
                need(box['kind']=='box','unsupported rail proxy')
                vertices=np.array(list(itertools.product([-.5,.5],repeat=3)))*box['size']+box['local']
                faces=[]
                for a,b,c,d in [(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]:
                    faces.extend([(a,b,c),(a,c,d)])
                # Duplicate vertices at the edges of a box for a flat, unrounded face.
                v=transform(vertices)[faces].reshape(-1,3)
                append(v,np.arange(len(v)),1)
    return shape(len(pts),tri,colors),np.array(pts),np.array(pts)[np.unique(np.array(tri)[np.array(colors)==1])]

def camera(actor,sheets,rail,rep,view):
    support=rep['request']['support']
    lateral=normal(np.subtract(support['from'],support['to']))
    vertical=np.array([0.,1.,0.])
    across=normal(np.cross(lateral,vertical))
    side=1 if (sheets[-1][0].mean(0)-actor[0].mean(0))@lateral>=0 else -1
    close=view=='close'
    eye=normal((across+side*lateral*(.86 if close else .40))*(-1 if view=='back'else 1)+vertical*(.12 if close else .09))
    right=normal(np.cross(vertical,eye))
    up=normal(np.cross(eye,right))
    basis=np.stack([right,up,eye])
    if close:
        p=np.vstack([v.reshape(-1,3)for v in sheets])
    else:
        p=np.vstack([actor.reshape(-1,3),rail])
    projected=p@basis.T
    lo,hi=projected.min(0),projected.max(0)
    center=(lo+hi)*.5
    scale=min((W-42)/(hi[0]-lo[0]),(H-42)/(hi[1]-lo[1]))
    if close:center[1]-=.24;scale*=1.32
    return dict(origin=(center@basis).tolist(),basis=basis.tolist(),pixelsPerMeter=float(scale))

def setup(root,out,index,view):
    rep,take,meta,actor,items,audit=source(root,index)
    events=read(out/(str(index)+'.events.json'))
    need(events['actor']==rep['binary']and events['source']==rep['input'],'stale navigation')
    static,points,rail=scenery(take,rep)
    sheets=[v[3]for v in items]
    cam=camera(actor,sheets,rail,rep,view)
    start=real(cam['origin'])+real(cam['basis'])+real(cam['pixelsPerMeter'])+static
    tags=[]
    for i,_,_ in meta['triangles']:
        name=meta['names'][meta['joints'][i]]
        tags.append(5 if name.endswith(('Hand','Forearm'))else 4 if name.endswith(('Shin','Foot','Thigh','Toes'))else 3)
    start+=shape(actor.shape[1],meta['triangles'],tags)
    support=rep['request']['support']
    axis=normal(np.subtract(support['from'],support['to']))
    for (key,d,review,v),event in zip(items,events['versions'],strict=True):
        need(sha(audit/(key+'.json'))==event['audit']and d['token']==event['token'],'stale event')
        uv=np.column_stack([v[0]@axis,v[0,:,1]])
        uv=(uv-uv.min(0))/np.ptp(uv,axis=0)
        start+=shape(v.shape[1],d['triangles'],[2]*len(d['triangles']),uv)
    start+=real(points)
    return start,events,cam,actor,sheets

@lru_cache(None)
def font(size):return ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size)
def text(d,x,y,s,c=INK,n=18):d.text((x,y),s,font=font(n),fill=c)
def tick(t):return '无'if t is None else f'F{t}'
def board(index,view,t,events,panels):
    im=Image.new('RGB',(WIDTH,HEIGHT),BG)
    d=ImageDraw.Draw(im)
    text(d,23,12,'挂布接触    /    '+('走位一'if index==0 else '走位二'),INK,27)
    text(d,500,18,VIEWS[view]+'     ·     三版同走位     ·     24 帧 / 秒',DIM,19)
    text(d,1260,12,f'F{t:03} / 123',TEAL,24)
    for i,(v,panel) in enumerate(zip(events['versions'],panels)):
        x=20+470*i
        r=v['rows'][t]
        d.rounded_rectangle((x,64,x+W,725),13,fill=PANEL)
        label=['原版','只沿横杆移动','按最终蒙皮拟合碰撞体'][i]
        text(d,x+15,76,label,INK,21)
        if i:text(d,x+333,79,'移位 %.0f mm'%(np.linalg.norm(v['delta'])*1000),DIM,15)
        im.paste(panel,(x,116))
        warning=r['pending']+r['unsure']
        if r['cross']:msg,color=f"穿面 {r['cross']} 对",RED
        elif warning:msg,color=f'未决 {warning} 对',AMBER
        elif r['between']:msg,color='帧间穿面',RED
        elif r['hits']:msg,color='模拟触碰',TEAL
        elif v['settled']is not None and t>=v['settled']:msg,color='已回落',TEAL
        elif r['swingMm']>10:msg,color='摆动中',AMBER
        else:msg,color='未触碰',DIM
        text(d,x+14,563,msg,color,19)
        text(d,x+147,565,f"间隙 {r['mm']:.1f} mm",INK,16)
        text(d,x+307,565,f"偏摆 {r['swingMm']:.0f} mm",AMBER,16)
        first=tick(v['firstProxy'])
        cross=tick(v['firstMesh'])
        end=tick(v['settled'])
        text(d,x+14,601,f'首触 {first}      首穿 {cross}      回落 {end}',DIM,17)
        line=lambda k:x+16+(W-32)*k/123
        height=lambda mm:699-46*min(1.,mm/500.)
        for value in [0,250,500]:
            d.line((line(0),height(value),line(123),height(value)),'#31445a')
        d.line([(line(j),height(item['swingMm']))for j,item in enumerate(v['rows'])],AMBER,2)
        for j,item in enumerate(v['rows']):
            if item['hits']:d.line((line(j)-1,707,line(j)+2,707),TEAL,4)
            if item['cross']or item['between']:d.line((line(j)-1,715,line(j)+2,715),RED,4)
        d.line((line(t),645,line(t),718),INK,2)
        if v['unresolved']:
            intervals=[f"F{a['tick']-1}→{a['tick']}" for a in v['rows']if a['pending']]
            text(d,x+169,78,f"{','.join(intervals)} 未决 {v['unresolved']} 对",AMBER,16)
    text(d,24,740,'模拟触碰',TEAL,17)
    text(d,145,740,'整帧或帧间穿面',RED,17)
    text(d,320,740,'偏摆 0–500 mm',AMBER,17)
    text(d,560,740,'间隙按演员与布面量取。回落指整幅布持续回到初始平面 10 mm 内。',DIM,17)
    text(d,24,770,'首触按碰撞体报告，首穿按整帧网格。画面只展示本次复核的演员、挂布、支架和地形。',DIM,15)
    return im

def compile_draw(out):
    if not(out/'Raster.dll').exists():
        env={**os.environ,'DOTNET_PROCESSOR_COUNT':'1','DOTNET_CLI_HOME':str(out)}
        compile_cs(out,'Raster',[HERE/'Raster.cs'],env)

def frames(root,out,index,view,ticks):
    start,events,cam,actor,sheets=setup(root,out,index,view)
    with subprocess.Popen([DOTNET/'dotnet.exe',out/'Raster.dll'],cwd=out,
            env={**os.environ,'DOTNET_PROCESSOR_COUNT':'1'},stdin=subprocess.PIPE,stdout=subprocess.PIPE)as child:
        try:
            child.stdin.write(struct.pack('<i',len(ticks))+start)
            for t in ticks:
                child.stdin.write(real(actor[t])+b''.join(real(s[t])for s in sheets))
                child.stdin.flush()
                panels=[Image.frombytes('RGB',(W,H),child.stdout.read(W*H*3))for _ in sheets]
                yield board(index,view,t,events,panels),cam
            child.stdin.close()
            need(child.wait()==0,'rasterizer')
        except BaseException:
            child.kill()
            raise

def render(root,out,index,view):
    name=f'{index}-{view}'
    start=time.perf_counter()
    args=['ffmpeg','-nostdin','-loglevel','error','-n','-filter_threads','1','-threads','1','-f','rawvideo',
          '-pix_fmt','rgb24','-s',f'{WIDTH}x{HEIGHT}','-r','24','-i','-','-an','-c:v','libx264','-threads','1',
          '-crf','16','-maxrate','2300k','-bufsize','3000k','-preset','veryfast','-pix_fmt','yuv420p',
          '-movflags','+faststart',str(out/(name+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE)as writer:
        for pic,cam in frames(root,out,index,view,range(124)):writer.stdin.write(pic.tobytes())
    need(writer.returncode==0,'encoder')
    save(out/(name+'.camera.json'),cam)
    print(name,round(time.perf_counter()-start,2),(out/(name+'.mp4')).stat().st_size,flush=True)

if __name__=='__main__':
    root,out=[Path(v).resolve(strict=True)for v in sys.argv[1:3]]
    compile_draw(out)
    for i in range(2):
        for v in VIEWS:render(root,out,i,v)
