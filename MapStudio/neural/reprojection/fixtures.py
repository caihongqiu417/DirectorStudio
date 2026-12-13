"""用确认后的盒体和地面做 CPU 解析求交。反向射线提供独立的显露真值。"""
import json
import zipfile
from pathlib import Path
import numpy as np


def load(root:Path, name):
    with zipfile.ZipFile(root/(name+'.zaojing')) as file:
        return json.loads(file.read('world.json'))


def camera(eye, target, width, height, scale):
    back = eye-target
    back /= np.linalg.norm(back)
    right = np.cross([0,1,0],back)
    right /= np.linalg.norm(right)
    m = np.eye(4)
    m[:3] = np.column_stack((right,np.cross(back,right),back,eye))
    near,far = .08*scale,100*scale
    y = 1/np.tan(np.radians(29))
    proj = np.array([[y*height/width,0,0,0],[0,y,0,0],
                     [0,0,-(far+near)/(far-near),-2*far*near/(far-near)],[0,0,-1,0]])
    return m,proj


def boxes(doc, scale, sign):
    items = []
    for n in doc['nodes']:
        b = n['body']
        assert b['shape']=='box' and n['snap']=='absolute' and n['rotation']==[0]*3 and n['scale']==[1]*3
        extent = np.array([b['width'],b['height'],b['depth']],np.float32)*scale/2
        center = np.array(n['position'],np.float32)*[sign*scale,scale,scale]+[0,extent[1],0]
        items.append(((center-extent).astype('f'),(center+extent).astype('f')))
    return items


def trace(eye,rays,objects):
    # 视线参数为 1 时在视空间向前一米。沿每个轴分别求进入和离开盒体的时间
    with np.errstate(divide='ignore',invalid='ignore'):
        inv = 1/np.where(np.abs(rays)<1e-9,1e-9,rays)
        floor = -eye[1]*inv[...,1]
        depth = np.where(floor>0, floor, np.inf)
        ids = np.isfinite(depth).astype(np.uint32)
        for j,(lo,hi) in enumerate(objects,3):
            a,b = (lo-eye)*inv,(hi-eye)*inv
            near = np.minimum(a,b).max(axis=-1)
            far = np.maximum(a,b).min(axis=-1)
            use = (near>0)&(near<=far)&(near<depth)
            depth[use],ids[use] = near[use],j
    return depth,ids


def render(doc, m, proj, rays, scale, sign, frame, prev, changed):
    eye,rot = m[:3,3].astype('f'),m[:3,:3].astype('f')
    objects = boxes(doc,scale,sign)
    depth,ids = trace(eye,rays,objects)
    ids[depth>100*scale] = 0
    d = np.where(ids,depth,0)
    points = eye+rays*d[...,None]
    normals = np.zeros_like(points)
    normals[ids==1,1] = 1
    for key,(lo,hi) in enumerate(objects,3):
        mask = ids==key
        distances = np.concatenate([points[mask]-lo,hi-points[mask]],axis=1)
        face = distances.argmin(axis=1)
        normals[mask] = np.eye(3)[face%3]*np.where(face[:,None]<3,-1,1)
    palette = [[127,176,202],[128,135,118],[0,0,0]]+[list(bytes.fromhex(n['tint'][1:])) for n in doc['nodes']]
    light = .72+.25*(normals@np.array([.35*sign,.86,.36],np.float32))
    p = np.floor(points*np.array([sign,1,1],np.float32)*4/scale).astype(np.int32)
    tile = ((p[...,0]+p[...,1]+p[...,2])%2)*.15+.9
    truth = np.clip(np.array(palette)[ids]*(tile*light)[...,None],0,255).astype('B')
    truth[ids==0] = palette[0]
    block = np.repeat((light*219).astype('B')[...,None],3,axis=2)
    block[ids==0] = [151,189,212]
    # 可控的逐帧噪声只用于合成压力测试，不能记作神经模型输出
    noise = np.random.default_rng(1234+frame).normal(0,10,truth.shape)
    if sign<0:
        noise = noise[:,::-1]
    raw = np.rint(np.clip(truth+noise,0,255)).astype('B')
    normal = np.rint((normals@rot+1)*127.5).clip(0,255).astype('B')
    f = dict(id=ids,depth=np.rint(d*1000)/1000,projection=proj,cameraToWorld=m,
             normal=normal,source=block,raw=raw,beauty=truth)
    if prev:
        old_m,old_objects = prev
        old_eye = old_m[:3,3].astype('f')
        # 对每个当前命中点，从上次相机直接向它发射射线。参数 1 表示恰好到达
        rays_to_hit = points-old_eye
        ratio,old_ids = trace(old_eye,rays_to_hit,old_objects)
        xyz = rays_to_hit@old_m[:3,:3].astype('f')
        inside = ((abs(xyz[...,0])*proj[0,0]<-xyz[...,2]) &
                  (abs(xyz[...,1])*proj[1,1]<-xyz[...,2]))
        f['oracle'] = (ids>0)&inside&(ratio>0)&(ratio<1-1e-4)
        touched = [i for i,n in enumerate(doc['nodes'],3) if n['id'] in changed]
        f['editMask'] = np.isin(ids,touched)|np.isin(old_ids,touched)
    return f,(m,objects)


def cases(args):
    variants = {'main':(1,1),'mirror':(1,-1),'large':(5,1),'small':(.25,1)}
    scale,sign = variants[args.candidate]
    w,h,fps = 320,180,24
    steps = {0:('empty',[],'从空白开始'),4:('built',[],'确认搭建'),
             82:('built-paint',['pillar'],'近柱换色'),87:('built-undo',['pillar'],'撤销换色'),
             92:('built-paint',['pillar'],'重做换色'),97:('swapped',['pillar','plinth'],'近柱和矮台换位'),
             102:('restored',['pillar','plinth'],'撤销换位')}
    def images():
        prev,revision = None,-1
        y,x = np.mgrid[:h,:w].astype('f')
        for i in range(144):
            changed = []
            if i in steps:
                name,changed,event = steps[i]
                revision+=1
                doc = load(args.root,name)
            if i==107:
                event = '模拟缺一帧'
            if i==112:
                event = '切到背面'
            if i==130:
                event = '未标记的急转身'
            t = np.clip((i-6)/36,0,2)
            side = (1-abs(t-1))*5-2.5
            # 前半段是平移加转向再原路回看，反面机位位于远墙和物件之间
            eye = np.array([side,1.9,6.0])
            target = np.array([side*.25,1.65,0.])
            if 112<=i<130:
                eye = np.array([-.9+(i-112)*.08,2.1,-2.55])
                target = np.array([.1,1.65,1.])
            if i>=130:
                eye = np.array([-2.+(i-130)*.11,1.7,6.])
                target = np.array([1.-(i-130)*.18,1.65,0.])
            transform = np.array([sign,1,1])*scale
            m,p = camera(eye*transform,target*transform,w,h,scale)
            rays = np.stack([(2*(x+.5)/w-1)/p[0,0],(1-2*(y+.5)/h)/p[1,1],-np.ones_like(x)],axis=2)
            f,prev = render(doc,m,p,rays.astype('f')@m[:3,:3].astype('f').T,scale,sign,i,prev,changed)
            f['event'] = event
            sample = dict(frame=i+int(i>=107),scope=doc['id'],changed=changed,cut=i==112)
            yield f, dict(sample=sample,keys=[None]*3+[n['id'] for n in doc['nodes']],revision=revision,
                          width=w,height=h,seconds=i/fps,projection=p.flatten('F').tolist(),
                          cameraToWorld=m.flatten('F').tolist())
    return dict(path=str(args.root),variant=args.candidate,scale=scale,mirror=sign<0,
                fps=fps,noiseSigma=10,seed=1234,model=None),images()
