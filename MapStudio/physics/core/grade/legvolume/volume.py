"""Measure box volume occupied by the actual closed thigh and shin meshes."""
import os
for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','UV_THREADPOOL_SIZE'):
    os.environ[key]='1'

import sys, hashlib, json, gzip, subprocess
from pathlib import Path
from itertools import combinations, product
import numpy as np
from scipy.spatial import ConvexHull

home=Path(__file__).resolve().parent
sys.path.insert(0,str(home.parents[1]/'project'/'feedbackcheck'))
from skin import Skin, GLB, rotation


def need(ok,msg):
    if not ok:
        raise ValueError(msg)


def convex(points):
    if len(points)<4 or np.linalg.matrix_rank(points-points[0],tol=1e-8)<3:
        return None
    h=ConvexHull(points)
    edges=h.simplices[:,[[0,1],[1,2],[0,2]]].reshape(-1,2)
    h.lines=np.unique(np.sort(edges,axis=1),axis=0)
    return h


def clipped_edges(a,b):
    # Each vertex of the overlap is an inside vertex or an edge-plane cut.
    # Distances and the clipping tolerance are expressed in millimetres.
    d=a.points@b.equations[:,:3].T+b.equations[:,3]
    start,end=a.lines.T
    ds,de=d[start],d[end]
    delta=de-ds
    t=np.divide(-ds,delta,out=np.zeros_like(ds),where=delta!=0)
    lo=np.maximum(0,np.where(delta<0,t,-np.inf).max(1))
    hi=np.minimum(1,np.where(delta>0,t,np.inf).min(1))
    valid=(lo<=hi)&~((ds>1e-8)&(de>1e-8)).any(1)
    x=a.points[start[valid]]
    step=a.points[end[valid]]-x
    return np.vstack((x+lo[valid,None]*step,x+hi[valid,None]*step))


def intersect(a,b):
    if a is None or b is None:
        return None
    if np.any(a.min_bound>=b.max_bound) or np.any(b.min_bound>=a.max_bound):
        return None
    return convex(np.unique(np.vstack((clipped_edges(a,b),clipped_edges(b,a))),axis=0))


def cc(h):
    return float(h.volume*.001) if h is not None else 0.


def union(parts):
    # Inclusion-exclusion across all four pieces, including cross-leg overlap.
    full={k:cc(v) for k,v in parts.items()}
    nonempty={k:v for k,v in parts.items() if v is not None}
    total=sum(full.values())
    cuts={}
    for count in range(2,len(nonempty)+1):
        for keys in combinations(nonempty,count):
            h=nonempty[keys[0]]
            for name in keys[1:]:
                h=intersect(h,nonempty[name])
            vol=cc(h)
            if vol>0:
                cuts['+'.join(keys)]=vol
                total+=(-1)**(count+1)*vol
    need(total>=max(full.values(),default=0)-1e-7,'联合体积小于单段体积')
    return dict(cc=total,parts=full,cuts=cuts)


def check_part(skin,part):
    triangles=skin.faces[skin.by_group[part]]
    edges=triangles[:,[[0,1],[1,2],[0,2]]].reshape(-1,2)
    _,counts=np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
    need((counts==2).all(),'腿部表面没有闭合')
    idx=np.unique(triangles)
    xyz=skin.local[idx]*1000
    h=convex(xyz)
    need(h is not None,'没有实体腿部')
    surface=skin.local[triangles]*1000-xyz.mean(0)
    volume=np.abs(np.linalg.det(surface)).sum()/6
    # Reject a convex hull that fills appreciable concavities in the mesh.
    gap=abs(float(h.volume)-volume)*.001
    need(gap<.001,'腿部网格非凸，不能使用这个积分器')
    return idx,dict(vertices=len(idx),faces=len(triangles),cc=cc(h),meshHullDeltaCC=gap,
        mesh=hashlib.sha256(xyz.tobytes()+triangles.tobytes()).hexdigest())


def scan(take,audit=None):
    data=json.loads(subprocess.check_output(['node','--v8-pool-size=1',str(home/'surface.mjs'),str(take)]))
    skin=Skin(data)
    box=GLB(data['box'])
    half=box.vertices.max(0)*1000
    need(np.array_equal(np.unique(box.vertices*1000,axis=0),np.array(list(product(*zip(-half,half))))),
         '需要居中箱体')
    hull=convex(box.vertices*1000)
    evidence=None
    if audit is not None:
        summary=json.loads((audit/'summary.json').read_bytes())
        bounds=json.loads((audit/'bounds.json').read_bytes())
        evidence=json.loads(gzip.decompress((audit/'rows.json.gz').read_bytes()))
        for r in (bounds,summary):
            need(r['source']==data['source'] and r['proof']==data['proof'],'工程和审核不一致')
        need(not summary['quick'] and bounds['complete'] and not bounds['visibleMismatch'] and
             hashlib.sha256(skin.raw).hexdigest()==summary['actorAsset'] and
             hashlib.sha256(box.raw).hexdigest()==bounds['glb'],'可见几何不一致')
    indices,geometry={},{}
    for s in ('Left','Right'):
        for bone in ('Thigh','Shin'):
            key=s+bone
            indices[key],geometry[key]=check_part(skin,key)
    steps=data['hz']//data['fps']
    records=[]
    for i in range(len(data['frames'])):
        verts,_=skin.poses(i,steps)
        for v in (verts if i else verts[-1:]):
            time,p,q=data['steps'][len(records)]
            need(abs(time-len(records)/steps)<1e-8,'步序不连续')
            rot=rotation(q)
            parts={}
            for key,idx in indices.items():
                points=((v[idx]-p)@rot)*1000
                free=np.any(points.min(0)>half) or np.any(points.max(0)<-half)
                parts[key]=None if free else intersect(convex(points),hull)
            row=union(parts)
            row['t']=time
            if evidence is not None:
                old=evidence[len(records)]
                need(time==old['timeFrame'],'子步时间不一致')
                for key,value in row['parts'].items():
                    depth=-old['bones'][key]
                    need(not (depth>.01 and value==0 or depth<-.01 and value>1e-8),
                         f'整面与占积有分歧 {time} {key} {depth} {value}')
            records.append(row)
    need(len(records)==len(data['steps']) and (evidence is None or len(records)==len(evidence)),'子步数不一致')
    return dict(source=data['source'],proof=data['proof'],hz=data['hz'],fps=data['fps'],
                audited=evidence is not None,geometry=geometry,samples=records)


if __name__=='__main__':
    take=Path(sys.argv[1])
    out=Path(sys.argv[2])
    result=scan(take,Path(sys.argv[3]) if len(sys.argv)>3 else None)
    with out.open('x',encoding='utf8') as f:
        json.dump(result,f,allow_nan=False,separators=(',',':'))
    print(out.name,len(result['samples']),max(result['samples'],key=lambda r:r['cc']))
