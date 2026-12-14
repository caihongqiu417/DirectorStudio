"""Box-local separating axes, signed surface witnesses and measured limb drives."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

here=Path(__file__).resolve().parent
tools=here.parents[1]/'project'
sys.path[:0]=[str(here.parent/'meshbounds'),str(tools/'recouplecheck')]
from bounds import check_box,need
from anchors import Skin,GLB,rotation,nearest_point
import numpy as np

def read(path):return json.loads(path.read_bytes())
def archive(path):return json.loads(gzip.decompress(path.read_bytes()))
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def depths(tris,h):
    """Largest uniform reduction of half-extents preserving box/triangle overlap.
    The separating axes stay fixed as the box shrinks. Only positive values
    represent penetration. Negative bounds here are not Euclidean gaps.
    """
    eye=np.eye(3)
    edge=np.roll(tris,-1,axis=1)-tris
    normal=np.cross(edge[:,0],edge[:,1])
    depth=np.min(h-np.maximum(tris.min(1),-tris.max(1)),axis=1)
    for axis in [normal]+[np.cross(e,u) for e in edge.transpose(1,0,2) for u in eye]:
        length=np.abs(axis).sum(1)
        projected=np.einsum('fij,fj->fi',tris,axis)
        required=np.maximum(projected.min(1),-projected.max(1))
        margin=np.abs(axis)@h-required
        depth=np.minimum(depth,np.where(length>1.e-15,margin/np.maximum(length,1.e-15),np.inf))
    return depth


def clipped(tri,h):
    poly=list(tri)
    for j in range(3):
        for sign in (-1,1):
            pts=[]
            for p,q in zip(poly,poly[1:]+poly[:1]):
                a=h[j]-sign*p[j];b=h[j]-sign*q[j]
                if a>=0:pts.append(p)
                if a*b<0:pts.append(p+(q-p)*(a/(a-b)))
            poly=pts
    need(bool(poly),'最深处没有面内见证点')
    return np.mean(poly,axis=0)


def sphere_gap(centres,radii,h):
    d=np.abs(centres)-h
    return np.linalg.norm(np.maximum(0,d),axis=1)+np.minimum(0,d.max(1))-radii


def poses(data):
    skin=Skin(data)
    count=data['hz']//data['fps']
    cache={}
    for x in data['samples']:
        t=x['tick']
        if t not in cache:cache[t]=skin.poses(t,count)
        i=round((x['time']-t+1)*count)-1
        v,j=cache[t]
        yield x,v[i],j[i],skin


def analyze(data,project,folder,rows):
    controls=archive(folder/'control.json.gz')
    box=GLB(data['box'])
    cfg=project['systems']['rigid']
    crate,=[b for b in cfg['bodies'] if b['id']==project['metadata']['port']['extras']['crate']]
    half=check_box(box,crate['shape']['size'])
    specs={s['joint']:s for s in cfg['proxies'] if s['actor']==project['metadata']['port']['extras']['actor']}
    out=[]
    for sample,v,j,skin in poses(data):
        t=sample['time'];r=rows[round(t*data['hz']/data['fps'])]
        ctr=controls['contact'][round(t*data['hz']/data['fps'])]
        free=controls['free'][round(t*data['hz']/data['fps'])]
        need(t==r['timeFrame'] and sample['box']['position']==ctr['box'],'子步箱轨不符')
        org=np.asarray(ctr['box'])
        B=rotation(sample['box']['rotation'])
        local=lambda pt:(np.asarray(pt)-org)@B
        tri=local(v)[skin.faces]
        inside=depths(tri,half)
        err=max(0,-r['gapMM'])-max(0,float(inside.max()*1000))
        need(abs(err)<1e-5,'可见面与独立分离轴判定不一致')
        rec=dict(time=t,box=sample['box'],gapMM=r['gapMM'],bone=r['bone'],pairs=r['pairs'],
                 rightGroundMM=r['ground']['Right']['gapMM'],sides={},contacts=[],independentErrorMM=abs(err))
        for name,p in sample['proxies'].items():
            spec=specs[name];side=name.removesuffix('Shin').removesuffix('Thigh')
            knee=j[skin.bones.index(side+'Shin')]
            offsets=np.asarray([s['offset'] for s in spec['shapes']])
            radius=np.asarray([s['radius'] for s in spec['shapes']])
            need(all(s['type']=='sphere' for s in spec['shapes']),'代理不是球组')
            pts=skin.by_group[name]
            idx=int(pts[inside[pts].argmax()])
            depth=max(0,1000*float(inside[idx]))
            need(abs(depth-max(0,-r['bones'][name]))<1e-5,'腿部可见面计算不一致')
            expected=rotation(p['target']['rotation']);actual=rotation(p['actual']['rotation'])
            need(p['actual']['position']==ctr['proxies'][name],'复算与已存代理位置不符')
            q=dict(gapMM=r['bones'][name],impulseNs=r['impulse'].get(name,0.),joint=knee.tolist(),
                   driveNs=p['driveNs'],limitNs=p['maxNs'],ratio=p['driveNs']/p['maxNs'],
                   axisDeg=float(np.degrees(np.arccos(np.clip((np.trace(expected.T@actual)-1)/2,-1,1)))),
                   centerMM=float(np.linalg.norm(np.subtract(p['target']['position'],p['actual']['position']))*1000),
                   noBoxDiffMM=float(np.linalg.norm(np.subtract(free['proxies'][name],ctr['proxies'][name]))*1000))
            if depth>0:
                pt=clipped(tri[idx],half-depth/1000+1.e-11)
                q.update(face=idx,pointLocal=pt.tolist(),pointXYZ=(pt@B.T+org).tolist())
            for mode in ('target','actual'):
                position=np.asarray(p[mode]['position']);rot=rotation(p[mode]['rotation'])
                centres=offsets@rot.T+position
                gaps=sphere_gap(local(centres),radius,half)
                endpoint=position+rot[:,1]*spec['halfHeight']*(1 if name.endswith('Thigh') else -1)
                q[mode]=dict(ball=int(np.argmin(gaps)),gapMM=float(gaps.min()*1000),endpoint=endpoint.tolist(),
                             kneeMM=float(np.linalg.norm(endpoint-knee)*1000))
            rec['sides'][name]=q
        for hit in sample['contacts']:
            anchor=np.asarray(hit['local'])@B.T+org
            indices=skin.by_group[hit['joint']]
            index,dist,near=nearest_point(anchor,v[skin.faces[indices]])
            rec['contacts'].append(dict(**hit,anchor=anchor.tolist(),distanceMM=float(dist),
                                         face=int(indices[index]),skinXYZ=near.tolist()))
        for name in set(r['impulse'])|{x['joint']for x in sample['contacts']}:
            impulse=sum(h['impulse']for h in sample['contacts']if h['joint']==name)
            need(abs(impulse-r['impulse'].get(name,0))<1e-7,'实际接触冲量不符')
        out.append(rec)
    return out


def catalog(trace):
    def summarize(name):
        seen=[(r['time'],r['sides'][name])for r in trace]
        def span(values):
            return dict(first=values[0],last=values[-1],count=len(values))if values else None
        touching=[t for t,q in seen if q['gapMM']<0]
        loaded=[t for t,q in seen if q['impulseNs']>1e-7]
        saturated=[t for t,q in seen if q['ratio']>=.9999]
        missed=[t for (s,x),(t,q)in zip(seen,seen[1:]) if q['impulseNs']>1e-7 and min(x['gapMM'],q['gapMM'])>0]
        worst=min(seen,key=lambda x:x[1]['gapMM'])
        return dict(intersection=span(touching),loaded=span(loaded),saturated=span(saturated),loadedApart=missed,
                    sumNs=sum(q['impulseNs']for _,q in seen),
                    offNs=sum(q['impulseNs']for t,q in seen if t in missed),
                    worst=dict(time=worst[0],gapMM=worst[1]['gapMM']))
    return {name:summarize(name)for name in trace[0]['sides']}


def run(take,audit,target,first=123,last=134):
    cmd=['node','--v8-pool-size=1',here/'witness.mjs',take,str(first),str(last)]
    data=json.loads(subprocess.check_output(cmd))
    summary=read(audit/'summary.json');bounds=read(audit/'bounds.json')
    manifest=read(take.parent/'report.json')
    entry,=[d for d in manifest['records'] if d['name']==take.name.removesuffix('.take.json')]
    need(data['trajectory']==entry['steps'] and data['source']==entry['token'] and data['proof']==entry['proof'],
         '工程清单或子步摘要错误')
    need(all(data[k]==summary[k] for k in ['source','proof','fps','hz','actorAsset'])
         and data['source']==bounds['source'] and data['proof']==bounds['proof']
         and not summary['quick'] and bounds['complete'] and not bounds['visibleMismatch'],'审核目录不符')
    need(len(data['samples'])==(last-first)*data['hz']//data['fps']+1,'帧段采样缺失')
    rows=archive(audit/'rows.json.gz')
    trace=analyze(data,read(take),audit,rows)
    peak=min(trace,key=lambda r:r['gapMM'])
    result=dict(source=data['source'],proof=data['proof'],trajectory=data['trajectory'],actorAsset=data['actorAsset'],
                audit=audit.name,run=take.parent.name,first=first,last=last,hz=data['hz'],fps=data['fps'],
                maxErrorMM=max(x['independentErrorMM']for x in trace),summary=catalog(trace),peak=peak,
                focus=next(t for t in trace if t['time']==129.5))
    folder=Path(tempfile.mkdtemp(prefix='probe-',dir=target))
    for name,value in [('actors',data),('trace',trace)]:
        with gzip.open(folder/(name+'.json.gz'),'xt',encoding='utf8')as f:
            json.dump(value,f,allow_nan=False,separators=(',',':'))
        result[name]=sha(folder/(name+'.json.gz'))
    with (folder/'report.json').open('x',encoding='utf8')as f:json.dump(result,f,allow_nan=False,indent=2)
    print(folder,flush=True)
    print(peak['time'],peak['bone'],peak['gapMM'],result['maxErrorMM'])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    for key in ('take','audit','target'):p.add_argument(key,type=Path)
    a=p.parse_args()
    a.target.mkdir(exist_ok=True,parents=True)
    run(a.take,a.audit,a.target)
