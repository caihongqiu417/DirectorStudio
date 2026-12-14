"""Build both columns from independent SDK replays of the same stage."""
from pathlib import Path
import json,sys,os
os.environ.update(OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',UV_THREADPOOL_SIZE='1')
here=Path(__file__).resolve().parent
tools=here.parents[1]/'project'
sys.path.insert(0,str(tools/'sustainview'))
from source import require,js,np,Skin,GLB,ground_data,rotation,digest,retrieve,inspect,Raster,basis,Image

def pigment(name):
    if name=='RightFoot':return 8
    if name=='LeftFoot':return 7
    if name.endswith(('Thigh','Shin','Pelvis')):return 4
    if name.endswith(('Forearm','Neck')):return 5
    if name.endswith(('Head','Hand')):return 6
    return 3

class Clip:
    def __init__(self,source,folder):
        self.take=json.loads(source.read_bytes())
        proof=source.with_name(source.name.removesuffix('.take.json')+'.json')
        summary=retrieve(folder,'summary')
        self.metrics=inspect(folder)
        bundle=js(tools/'bedcheck'/'replay.mjs',source,'--bed','--forces')
        data=bundle['data']
        require(summary['source']==digest(source) and summary['proof']==digest(proof),'审核目录与工程不匹配')
        for k in ('source','proof','actorAsset','fps','hz','boxId','id'):
            require(data[k]==summary[k],'实算与网格不匹配 '+k)
        manifest=json.loads((source.parent/'report.json').read_bytes())['records']
        entry,=[r for r in manifest if r['name']==source.name.removesuffix('.take.json')]
        require(entry['token']==data['source'] and entry['proof']==data['proof'] and
                all(entry[k]==bundle['verification'][k] for k in ('steps','hits','response')),'物理轨迹或合力记录不符')
        self.reference=dict(name=source.name,run=source.parent.name,audit=folder.name,
                            proof=summary['proof'],actorAsset=summary['actorAsset'],source=summary['source'],
                            fps=data['fps'],hz=data['hz'],verification=bundle['verification'])
        self.fps,self.steps=data['fps'],data['hz']//data['fps']
        self.after=data['frames']
        self.n=len(self.after)
        self.rows=retrieve(folder,'rows')
        self.strict=retrieve(folder,'strict')['1']
        require(len(self.rows)==(self.n-1)*self.steps+1 and
                all(row['endpoint'] and row['tick']==i for i,row in enumerate(self.rows[::self.steps])),'作品帧或物理步缺失')
        actor=Skin(data)
        vertices=[]
        for i in range(self.n):
            v,joints=actor.poses(i,1)
            require(np.max(np.abs(joints[0]-actor.target[i]))<1e-5,'骨架重建误差超限')
            vertices.append(v[0])
        self.body=[np.stack(vertices)]
        ground=ground_data(self.take)
        self.floor=ground.tris.reshape(-1,3)
        kinds={k:i%2 for i,k in enumerate(dict.fromkeys(k for k,_ in ground.refs))}
        m=len(self.floor)
        bx=GLB(data['box'])
        self.box=np.stack([bx.vertices@rotation(r['box']['rotation']).T+r['box']['position'] for r in self.after])
        faces=[np.column_stack((np.arange(m).reshape(-1,3),[kinds[k] for k,_ in ground.refs])),
               np.column_stack((bx.faces.astype(int)+m,np.full(len(bx.faces),2))),
               np.column_stack((actor.faces.astype(int)+m+len(bx.vertices),
                               [pigment(n) for n in actor.names[actor.group]]))]
        self.topology=np.concatenate(faces).astype('<i4')
        self.focus=np.stack([np.asarray(f['joints']['RightFoot']) for f in self.after])
        self.pelvis=np.stack([np.asarray(f['joints']['Pelvis']) for f in self.after])
        self.travel=np.linalg.norm((self.box.mean(1)-self.box[0].mean(0))[:,::2],axis=1)*1000

def pair(base,trial,old,new):
    label=json.loads((trial/'report.json').read_bytes())['records'][0]['name']+'.take.json'
    a,b=Clip(base/label,old),Clip(trial/label,new)
    require(a.n==b.n and a.fps==b.fps and a.steps==b.steps and np.array_equal(a.floor,b.floor)
            and a.take['systems']==b.take['systems'],'两个镜头使用不同的系统或时基')
    require(a.reference['source']==b.take['metadata']['deflect']['source'],'原版与改动版无法配对')
    return a,b

def camera(versions,side,w,h):
    axes=basis([side,.22 if side==1 else .45,-.45*side])
    pts=np.concatenate([x.reshape(-1,3) for v in versions for x in (v.body[0],v.box)])@axes
    lo,hi=pts.min(0),pts.max(0)
    return axes,((hi+lo)/2)@axes.T,min((w-42)/(hi[0]-lo[0]),(h-24)/(hi[1]-lo[1]))
