"""Isolate the three-dimensional regions of the legs inside the measured box."""
import sys
from types import SimpleNamespace

from audit import (PARTS,here,read,archive,need,sha,GLB,Skin,np,Path,json,
                   subprocess,rotation,check_box)
from shots import Raster,Image,ImageDraw,font,SKY,PEACH,FG,MUTE,BG,MINT,LINE
from replay import basis

MARKS=(130,150.375,180)


def shells(v,folder):
    take=read(v)
    report=read(folder/'summary.json')
    need(sha(folder/'rows.json.gz')==report['rows'],'占积记录改变')
    records=archive(folder/'rows.json.gz')
    data=json.loads(subprocess.check_output(['node','--v8-pool-size=1',here.parent/'legvolume/surface.mjs',v]))
    need(data['source']==report['source']and data['proof']==report['proof'] and
         sha(v.with_name(v.name.replace('.take.json','.steps.json')))==report['trajectory'],'工程或物理轨迹不同')
    rig=Skin(data)
    box=GLB(data['box'])
    crate,=[b for b in take['systems']['rigid']['bodies']if b['id']==take['metadata']['port']['extras']['crate']]
    half=check_box(box,crate['shape']['size'])*1000
    indices,faces={},{}
    for n in PARTS:
        f=rig.faces[rig.by_group[n]]
        indices[n]=np.unique(f)
        faces[n]=np.searchsorted(indices[n],f).tolist()
    frames=[]
    sub=data['hz']//data['fps']
    for t in MARKS:
        tick=int(np.ceil(t))
        i=round((1+t-tick)*sub)-1
        mesh=rig.poses(tick,sub)[0][i]
        actual,pos,rot=data['steps'][round(t*sub)]
        need(actual==t,'子步时刻不一致')
        local=(mesh-pos)@rotation(rot)*1000
        frames.append({k:local[idx].tolist()for k,idx in indices.items()})
    payload=json.dumps(dict(faces=faces,half=half.tolist(),frames=frames),allow_nan=False)
    result=json.loads(subprocess.check_output(['node','--v8-pool-size=1',here/'solid.mjs','--shells'],
                                            input=payload.encode()))
    layers=[]
    for t,record in zip(MARKS,result):
        source=records[round(t*sub)]
        need(abs(source['cc']-record['cc'])<1.e-6,'画面实体和体积记录不同')
        vertices,groups=[],[]
        for n,shell in record['shells'].items():
            vertices.extend(shell)
            groups.extend([7 if n.startswith('Left')else 8]*len(shell))
        pts=np.asarray(vertices).reshape(-1,3)
        need(len(pts) and np.all(np.abs(pts)<half+.00001),'应当只有箱内三角形')
        topology=np.column_stack((np.arange(len(pts)).reshape(-1,3),groups)).astype('<i4')
        # There is no ground or shadow in this view.
        layer=SimpleNamespace(box=pts[None],body=[[np.empty((0,3))]],floor=np.empty((0,3)),topology=topology,
                              after=[dict(joints={'LeftFoot':[0,0,0],'RightFoot':[0,0,0]})])
        layers.append((source,layer))
    return layers


def draw(film,cases):
    log=read(film/'film.json')
    need(len(cases)==3,'需要三份对照')
    for (take,folder),item in zip(cases,log['records']):
        need(item['audit']==sha(folder/'summary.json')and item['ref']['source']==sha(take),
             '与原速片的三栏顺序不符')
    samples=[shells(t,f)for t,f in cases]
    out=Image.new('RGB',(1600,1133),BG)
    d=ImageDraw.Draw(out)
    def text(x,y,s,n=17,c=FG,a='lm'):
        d.text((x,y),s,font=font(n),fill=c,anchor=a)
    text(16,33,'从箱内看双腿穿入的部分',25)
    text(785,34,'浅蓝为左腿',18,SKY)
    text(932,34,'橙红为右腿',18,PEACH)
    text(1584,34,'仅显示箱内实体    /    体积单位为立方厘米',17,MUTE,'rm')
    d.line((16,60,1584,60),fill=LINE)
    for j,r in enumerate(log['records']):
        text(16+528*j,88,r['title'],20,MINT if j else FG)
    cameras=[]
    for i,t in enumerate(MARKS):
        allpts=np.concatenate([sample[i][1].box[0]for sample in samples])
        axes=basis([-.18,-.48,-1])
        pts=allpts@axes
        lo,hi=pts.min(0),pts.max(0)
        centre=(lo+hi)@axes.T/2
        scale=min(460/(hi[0]-lo[0]),187/(hi[1]-lo[1]))
        cameras.append(dict(time=t,centre=centre.tolist(),axes=axes.tolist(),pixelsPerMM=scale))
        y=114+i*322
        for j,s in enumerate(samples):
            x=16+528*j
            src,layer=s[i]
            text(x,y+12,'F%g'%t,19)
            text(x+511,y+12,'去重后 %.3f'%src['cc'],18,FG,'rm')
            painter=Raster(layer)
            try:out.paste(painter.paint(0,0,(axes,centre,scale),512,225),(x,y+32))
            finally:painter.close()
            d.line((x+13,y+236,x+13+20*scale,y+236),fill=FG,width=2)
            text(x+23+20*scale,y+236,'20 mm',14)
            text(x,y+281,'左 %.3f'%src['leftCC'],17,SKY)
            text(x+168,y+281,'右 %.3f'%src['rightCC'],17,PEACH)
            text(x+511,y+281,'最深 %.2f mm'%(-src['gapMM']),16,MUTE,'rm')
    d.line((16,1075,1584,1075),fill=LINE)
    text(16,1102,'同一行共用箱体局部机位与比例。各行单独放大，比例尺为 20 毫米。体积由闭合三角网格裁切、去重后计算。',17,MUTE)
    need(not (film/'inside.png').exists()and not (film/'inside.json').exists(),'已有对照图')
    out.save(film/'inside.png')
    with (film/'inside.json').open('x',encoding='utf8')as f:
        json.dump(dict(cameras=cameras,picture=sha(film/'inside.png'),film=sha(film/'film.json')),
                  f,allow_nan=False,indent=2)


if __name__=='__main__':
    target,*paths=map(Path,sys.argv[1:])
    need(len(paths)==9,'指定影片目录与三组三件输入')
    draw(target,list(zip(paths[::3],paths[2::3])))
