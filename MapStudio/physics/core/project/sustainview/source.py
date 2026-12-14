"""Verified streams prepared for CPU review. No cache is read without a matching take."""
import os,sys,json,subprocess,math
from hashlib import sha256
from pathlib import Path

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'sustaincheck'))
os.environ.update(OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1',UV_THREADPOOL_SIZE='1')
from torso import read,compare,match
from catalog import inspect
from assess import js,prior,require,retrieve
from review import ground_data,Skin,GLB,rotation
import numpy as np
from PIL import Image


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


class Pair:
    def __init__(self,parent,previous,film):
        self.audit=parent
        paths=[]
        # Find each independent audit by its source digest, not by its display label.
        known={}
        for p in parent.glob('audit-*/summary.json'):
            known[json.loads(p.read_bytes())['source']]=p.parent
        for t in (previous,film):
            folder=known[digest(t)]
            inspect(folder)
            record=read(t,folder)
            paths.append(record)
        self.compare=compare(*paths)
        require(self.compare['sameBox'] and self.compare['sameContacts'] and self.compare['maxLowerMM']==0,
                '腿部或箱轨不同，不能共用足部机位')
        self.before,self.after=[v[1] for v in paths]
        self.n=self.compare['frames']
        self.fps=paths[1][2]['fps']
        self.steps=paths[1][2]['hz']//self.fps
        self.compare['matchedSteps']=match(film,known[digest(film)])
        self.log=retrieve(known[digest(film)],'rows')
        self.clock=paths[1][0]['metadata']['sustain']['phase']
        self.proof=[]
        self.body=[]
        for index,t in enumerate((previous,film)):
            timeline=js(prior/'probe.mjs',t,t.with_name(t.name.removesuffix('.take.json')+'.json'))
            record=paths[index][2]
            for key in ('source','proof','actorAsset','hz','fps','id','boxId'):
                require(record[key]==timeline[key],'重算、蒙皮或作品不匹配 '+key)
            self.proof.append(dict(take=t.name,folder=known[digest(t)].name,**{
                k:record[k] for k in ('source','proof','actorAsset','hz','fps','id','boxId')}))
            skin=Skin(timeline)
            vertices=[]
            for i in range(self.n):
                mesh,joints=skin.poses(i,1)
                require(np.max(np.abs(joints[0]-skin.target[i]))<1.e-5,'骨架偏离证据')
                vertices.append(mesh[0])
            self.body.append(np.stack(vertices))
            if index:
                require(np.array_equal(topology,skin.faces),'两版演员拓扑不同')
            topology=skin.faces
        terrain=ground_data(paths[1][0])
        self.floor=terrain.tris.reshape(-1,3)
        m=len(self.floor)
        floor_kind={k:i%2 for i,k in enumerate(dict.fromkeys(k for k,_ in terrain.refs))}
        faces=[np.column_stack((np.arange(m).reshape(-1,3),[floor_kind[k] for k,_ in terrain.refs]))]
        box=GLB(timeline['box'])
        self.box=np.stack([box.vertices@rotation(f['box']['rotation']).T+f['box']['position'] for f in self.after])
        faces.append(np.column_stack((box.faces.astype(int)+m,np.full(len(box.faces),2))))
        def color(name):
            if name=='RightFoot':return 8
            if name=='LeftFoot':return 7
            if name.endswith(('Thigh','Shin','Pelvis')):return 4
            if name.endswith(('Forearm','Neck')):return 5
            if name.endswith(('Head','Hand')):return 6
            return 3
        faces.append(np.column_stack((topology.astype(int)+m+len(box.vertices),
                                      [color(n) for n in skin.names[skin.group]])))
        self.topology=np.concatenate(faces).astype('<i4')
        self.focus=[]
        self.angles=[]
        self.shifts=[]
        for a,b in zip(self.before,self.after):
            x,y=a['joints'],b['joints']
            u=np.subtract(x['Head'],x['Pelvis'])
            v=np.subtract(y['Head'],y['Pelvis'])
            self.angles.append(math.degrees(math.acos(np.clip((u@v)/np.linalg.norm(u)/np.linalg.norm(v),-1,1))))
            self.shifts.append(math.dist(x['Head'],y['Head'])*1000)
            self.focus.append(dict(pelvis=np.array(x['Pelvis']),head=np.array(x['Head']),
                                   foot=np.array(x['RightFoot'])))
        require(abs(max(self.angles)-self.compare['peakDegrees'])<1.e-5,'倾角不一致')
        for t,row in enumerate(self.log[::self.steps]):
            require(row['endpoint'] and row['tick']==t,'缺失作品帧')


def basis(eye):
    def unit(v):
        return np.array(v)/np.linalg.norm(v)
    n=unit(eye)
    r=unit(np.cross(n,[0,1,0]))
    return np.stack((r,-np.cross(r,n),n),axis=1)


def fixed(pairs,side,w,h):
    axes=basis([side,.22 if side==1 else .34,-side*.24])
    points=np.concatenate([p.reshape(-1,3) for pair in pairs for p in (*pair.body,pair.box)])@axes
    lo,hi=points.min(0),points.max(0)
    scale=min((w-52)/(hi[0]-lo[0]),(h-32)/(hi[1]-lo[1]))
    return axes,((lo+hi)*.5)@axes.T,scale


class Raster:
    def __init__(self,clip):
        self.clip=clip
        self.sender=subprocess.Popen(['node','--v8-pool-size=1',here/'raster.mjs'],
            stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        self.table=clip.topology
    def close(self):
        self.sender.stdin.close()
        require(self.sender.wait()==0,'绘制失败')
    def paint(self,i,version,view,w,h):
        axes,focus,scale=view
        def px(pts):
            return ((pts-focus)@axes)*(scale*2)+[w,h,0]
        c=self.clip
        world=np.concatenate([c.floor,c.box[i],c.body[version][i]])
        v=px(world).astype('<f4')
        shadows=[]
        for key in ['LeftFoot','RightFoot']:
            foot=np.array(c.after[i]['joints'][key])
            foot[1]-=.064
            x,y,_=px(foot)
            shadows.append([x,y,scale*.36,scale*.13])
        box=c.box[i].mean(0)
        box[1]=c.box[i,:,1].min()
        x,y,_=px(box)
        shadows.append([x,y,scale*.98,scale*.34])
        header=np.array([w,h,len(v),len(self.table),len(shadows)],'<i4')
        self.sender.stdin.write(header.tobytes()+v.tobytes()+self.table.tobytes()+np.array(shadows,'<f4').tobytes())
        self.sender.stdin.flush()
        self.table=np.empty((0,4),'<i4')
        rgb=self.sender.stdout.read(w*h*3)
        require(len(rgb)==w*h*3,'不完整的渲染帧')
        return Image.frombytes('RGB',(w,h),rgb)
