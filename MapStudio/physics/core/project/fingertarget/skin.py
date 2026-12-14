"""Reconcile GLB joint weights with the exact recorded triangle order."""
import sys,json,struct,itertools,hashlib,zipfile
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'holdmeasure'))
from measure import Frame,need,read,sha,vec
from compression import zstd
FLIP=np.array([-1.,1.,1.])
QFLIP=np.array([1.,-1.,-1.,1.])
NAMES=['Thumb','Index','Middle','Ring','Little']
def quat(r):return Rotation.from_quat([r[k]for k in 'xyzw'])
def as_object(q):return dict(zip('xyzw',q.as_quat().tolist()))

class GLB:
    def __init__(self,path):
        with path.open('rb') as f:
            magic,version,length,size,tag=struct.unpack('<5I',f.read(20))
            need(magic==0x46546c67 and version==2 and tag==0x4e4f534a,'GLB header')
            d=self.doc=json.loads(f.read(size))
            size,kind=struct.unpack('<II',f.read(8))
            need(kind==0x004e4942,'geometry block')
            self.bytes=f.read(size)
        self.nodes=d['nodes']
        self.ids={v['name']:i for i,v in enumerate(self.nodes) if v.get('name')}
        self.parent={j:i for i,n in enumerate(self.nodes) for j in n.get('children',[])}
        self.parts={}
        for n in self.nodes:
            if 'mesh' not in n or 'skin' not in n:continue
            for p in d['meshes'][n['mesh']]['primitives']:
                self.parts.setdefault(p['material'],[]).append((p,n['skin']))

    def get(self,idx):
        a=self.doc['accessors'][idx]
        v=self.doc['bufferViews'][a['bufferView']]
        ty=np.dtype({5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']])
        columns={'VEC3':3,'VEC4':4,'SCALAR':1,'MAT4':16}[a['type']]
        need('sparse' not in a and v.get('buffer',0)==0,'unsupported accessor')
        values=np.ndarray((a['count'],columns),ty,self.bytes,v.get('byteOffset',0)+a.get('byteOffset',0),
                          strides=(v.get('byteStride',columns*ty.itemsize),ty.itemsize)).copy()
        return values/np.iinfo(ty).max if a.get('normalized') else values

    def part(self,name,wrist):
        m=int(name.split(' · ')[0])
        body={wrist}
        while True:
            nxt=body|{k for k,v in self.parent.items() if v in body}
            if nxt==body:break
            body=nxt
        found=[]
        for p,slot in self.parts.get(m,[]):
            a=p['attributes']
            need('WEIGHTS_1'not in a,'multiple weight channels')
            skin=self.doc['skins'][slot]
            joints=np.array(skin['joints'])
            local=self.get(a['JOINTS_0'])
            joint=joints[local]
            weights=self.get(a['WEIGHTS_0']).astype(float)
            weights/=weights.sum(1,keepdims=True)
            face=self.get(p['indices']).reshape(-1,3)
            onhand=(weights*np.isin(joint,list(body))).sum(1)>=.5
            face=face[np.all(onhand[face],axis=1)]
            if not len(face):continue
            points=self.get(a['POSITION'])
            bind=self.get(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
            coords=np.einsum('...ij,...j->...i',bind[local][:,:,:3,:3],points[:,None,:])+bind[local][:,:,:3,3]
            found.append((face,joint,weights,coords*FLIP))
        need(len(found)==1,('hand material ambiguous',name,len(found)))
        return found[0]

def triangles(frame,index):
    pieces=[]
    for name,count,offset in frame.groups[index][2]:
        pieces.append(np.frombuffer(frame.raw,dtype='<f4',count=count*9,offset=offset).reshape(count,3,3))
    return np.vstack(pieces).astype(float)

class Skin:
    def __init__(self,asset,actor,side,frame,slot):
        self.side=side
        byname={j['name']:j for j in actor['joints']}
        self.fingers=[[asset.ids[byname[side+d+str(i)]['source']] for i in [1,2,3]] for d in NAMES]
        wrist=asset.ids[byname[side+'Hand']['source']]
        self.rest={}
        for chain in self.fingers:
            for j,bone in enumerate(chain):
                if j:need(asset.parent[bone]==chain[j-1],'non-adjacent finger chain')
                self.rest[bone]=Rotation.from_quat(QFLIP*asset.nodes[bone].get('rotation',[0,0,0,1]))
        self.indices=[]
        self.positions=[]
        self.winding=[]
        self.groups=[]
        ids,weights,local=[],[],[]
        raw=triangles(frame,slot)
        start=0
        total=0
        for name,count,_ in frame.groups[slot][2]:
            self.groups.append(np.arange(start,start+count))
            face,joint,w,p=asset.part(name,wrist)
            need(len(face)==count,('topology mismatch',name,len(face),count))
            measured=raw[start:start+count].reshape(-1,3)
            def error(order):
                ix=face[:,order].reshape(-1)
                _,first,rev=np.unique(ix,return_index=True,return_inverse=True)
                return float(np.max(np.abs(measured-measured[first[rev]])))
            tests=sorted((error(o),o) for o in itertools.permutations(range(3)))
            need(tests[0][0]<1e-8 and tests[1][0]>1e-5,('winding mismatch',name,tests))
            self.winding.append(tests[0][1])
            ix=face[:,tests[0][1]].reshape(-1)
            unique,first,rev=np.unique(ix,return_index=True,return_inverse=True)
            self.positions.extend(first+start*3)
            self.indices.extend(rev+total)
            ids.append(joint[unique])
            weights.append(w[unique])
            local.append(p[unique])
            total+=len(unique)
            start+=count
        self.positions=np.array(self.positions)
        self.indices=np.array(self.indices).reshape(-1,3)
        self.ids=np.vstack(ids)
        self.weights=np.vstack(weights)
        self.local=np.vstack(local)
        self.parts={}
        tip=np.isin(self.ids,[c[-1] for c in self.fingers])
        tip_faces=(self.weights*tip).sum(1)[self.indices].mean(1)>.5
        self.exposed=np.concatenate([group for group in self.groups if np.any(tip_faces[group])])
        for chain in self.fingers:
            for bone in chain:
                vertex,sub=np.where((self.ids==bone)&(self.weights>0))
                self.parts[bone]=(vertex,self.weights[vertex,sub,None],self.local[vertex,sub])

    def pose(self,actor,mesh):
        joints={j['name']:j for j in actor['joints']}
        points=mesh.reshape(-1,3)[self.positions]
        need(np.array_equal(points[self.indices],mesh),'topology changed')
        chains=[]
        for digit,chain in enumerate(self.fingers):
            parts=[]
            for i,bone in enumerate(chain):
                b=joints[self.side+NAMES[digit]+str(i+1)]
                parts.append((vec(b['position']),quat(b['rotation']),quat(b['localRotation'])))
            chains.append(parts)
        return points,chains

    def forward(self,points,chains,changes):
        moved=points.copy()
        result={}
        for digit,offsets in changes.items():
            prev=Rotation.identity()
            shift=np.zeros(3)
            for i,(bone,dq) in enumerate(zip(self.fingers[digit],offsets,strict=True)):
                pos,rot,local=chains[digit][i]
                q=prev*rot*dq
                root=prev.apply(pos)+shift
                ix,w,p=self.parts[bone]
                moved[ix]+=w*(q.apply(p)-rot.apply(p)+root-pos)
                prev=q*rot.inv()
                shift=root-prev.apply(pos)
                result[bone]=(root,q)
        return moved,result

    def baseline(self,points,chains):
        x=np.zeros_like(points)
        wsum=np.zeros(len(points))
        for digit,chain in enumerate(self.fingers):
            for i,bone in enumerate(chain):
                pos,rot,_=chains[digit][i]
                ix,w,p=self.parts[bone]
                x[ix]+=w*(rot.apply(p)+pos)
                wsum[ix]+=w[:,0]
        subset=wsum>1-1e-7
        errors=np.linalg.norm(x[subset]-points[subset],axis=1)*1000
        return int(sum(subset)),float(errors.max()),float(np.median(errors))

def inputs(job,k):
    with zipfile.ZipFile(job/(k+'.directorpack')) as z:doc=json.loads(z.read('project.director'))
    cue,=doc['handoffs']
    asset,=[a['asset'] for a in doc['actors'] if a['id']==cue['giver']]
    kind,model=asset.split(':',1)
    need(kind=='casting' and Path(model).name==model,'need a local rig')
    path=HERE.parents[4]/'Assets/StreamingAssets/Casting'/model/(model+'.glb')
    states=read(job/(k+'.states.json'))['states']
    world=read(job/(k+'.world.json'))['frames']
    slot,=[i for i,h in enumerate(states[0]['row']['hands']) if h['actor']==cue['giver'] and h['hand']==cue['giverHand']]
    def actor(t):
        owner,=[a for a in world[t]['actors'] if a['id']==cue['giver']]
        return owner
    report,=[v for v in read(job/'report.json') if str(v['k'])==k]
    need(sha(job/(k+'.diff.bin'))==report['diff'] and sha(job/(k+'.directorpack'))==report['copy'],'capture binding')
    with (job/(k+'.digits.bin')).open('rb') as f:
        labels=[np.frombuffer(f.read(struct.unpack('<i',f.read(4))[0]),dtype=np.uint8)for _ in range(4)]
    return path,states,actor,slot,cue,report,labels[slot]

if __name__=='__main__':
    job=Path(sys.argv[1]).resolve()
    for k in '01':
        asset,states,actor,slot,cue,report,labels=inputs(job,k)
        with (job/(k+'.diff.bin')).open('rb') as f:
            for t in report['changed']:
                frame=Frame(f,t)
                if t==report['changed'][0]:
                    sk=Skin(GLB(asset),actor(t),cue['giverHand'],frame,slot)
                    print(k,sk.winding,sk.indices.shape,len(sk.positions))
                x,b=sk.pose(actor(t),triangles(frame,slot))
                print(k,t,sk.baseline(x,b))
