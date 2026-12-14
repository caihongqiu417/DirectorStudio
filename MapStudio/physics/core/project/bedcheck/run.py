"""Independent surface, load and bed audit of one recorded rehearsal."""
import argparse
import gzip
import json
import os
import sys
from pathlib import Path
from tempfile import mkdtemp
from hashlib import sha256

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'sustaincheck'))
os.environ['UV_THREADPOOL_SIZE']='1'
from sample import run,js,require,save,audit
from assess import assess
from review import ground_data,rotation,GLB,under,exact,cross
import numpy as np


def ground_gap(ground,points,faces):
    ix,tri=ground.local(points)
    area=cross((tri[:,1]-tri[:,0])[:,[0,2]],(tri[:,2]-tri[:,0])[:,[0,2]])
    ix=ix[abs(area)>1.e-14]
    tri=ground.tris[ix]
    if not len(tri):
        return None
    gap=under(points,tri)
    hit=exact(points,np.arange(len(points)),np.arange(len(faces)),faces,tri,gap)
    if hit is None:
        return None
    bed,face=ground.refs[ix[hit['floorFace']]]
    return dict(bed=bed,face=face,boxFace=hit['shoeFace'],gapMM=hit['gapMM'],point=hit['shoeXYZ'],
                clipped=not bool(np.all(np.isfinite(gap).any(1))))


def inspect_bed(data,control,support,project):
    ground=ground_data(project)
    box=GLB(data['box'])
    samples=[s for f in data['frames'] for s in f['substeps']]
    require(len(samples)==len(support),'箱体与地面日志长度不一致')
    for s,r in zip(samples,support):
        pts=box.vertices@rotation(s['rotation']).T+s['position']
        r['geometry']=ground_gap(ground,pts,box.faces)
    rows=[v for v in support if v['time']>=0]
    valid=[v for v in rows if v['geometry'] is not None]
    earliest=min((i for i,v in enumerate(control['contact']) if v['forces']),default=len(rows))
    def trajectory(key):
        p=np.asarray([v['box'] for v in control[key]])*1000
        motion=p-p[0]
        return dict(first=p[0].tolist(),before=motion[earliest-1].tolist(),
                    end=motion[-1].tolist(),travelXZMM=np.linalg.norm(motion[-1,::2]),
                    peakXZMM=np.linalg.norm(motion[:,::2],axis=1).max())
    def extreme(op):
        if not valid:
            return None
        s=op(valid,key=lambda v:v['geometry']['gapMM'])
        return dict(time=s['time'],**s['geometry'])
    wall=[s['time'] for s in rows if any(abs(e['normal'][1])<.25 and e['impulse']>1.e-7 for e in s['anchors'])]
    def horizontal(s):
        return [v for v in s['response'] if v['magnitude']>1.e-7 and abs(v['vector'][1])<.25*np.linalg.norm(v['vector'])]
    def counts(series):
        return {k:sum(1 for s in series if s[k]) for k in ('manifolds','points','solvers','anchors','response')}
    return dict(samples=len(rows),beforeF0=len(samples)-len(rows),visible=len(valid),
                clipped=sum(v['geometry']['clipped'] for v in valid),inside=sum(1 for v in valid if v['geometry']['gapMM']<0),
                closest=extreme(min),highest=extreme(max),contact=trajectory('contact'),free=trajectory('free'),
                allRecords=counts(support),visibleRecords=counts(rows),wallNormals=wall,
                nearHorizontal=[s['time'] for s in rows if horizontal(s)])


def verify_record(row,source,proof):
    keys=['hits','steps']
    if 'response' in row or 'response' in source:
        keys.append('response')
    require(row['token']==source['source'] and row['proof']==proof and
            all(k in row and row[k]==source.get(k) for k in keys),'清单与独立子步不符')


def execute(take,out,mode,quick=False):
    options=['--'+mode]
    if mode=='bed':
        records=json.loads((take.parent/'report.json').read_bytes())['records']
        row,=[r for r in records if r['name']==take.name.removesuffix('.take.json')]
        if 'response' in row:
            options.append('--forces')
    bundle=js(here/'replay.mjs',take,*options)
    project=json.loads(take.read_bytes())
    data,controls,source,support=[bundle[k] for k in ('data','controls','verification','support')]
    proof=take.with_name(take.name.removesuffix('.take.json')+'.json')
    require(data['source']==sha256(take.read_bytes()).hexdigest() and
            data['proof']==sha256(proof.read_bytes()).hexdigest(),'工程或表演摘要已变化')
    if mode=='bed':
        verify_record(row,source,data['proof'])
    n=data['hz']//data['fps']
    for key in ('contact','free'):
        require(not any(s['forces'] for s in controls[key][:n]),'首帧已有接触')
        controls[key]=controls[key][n-1:]
    rigid=project['systems']['rigid']
    crate,=[b for b in rigid['bodies'] if b['id']==data['boxId']]
    controls.update(mass=crate['mass'],gravity=rigid.get('gravity',[0,-9.81,0]))
    result=inspect_bed(data,controls,support,project)
    directory=Path(mkdtemp(prefix='floor-' if quick else 'review-',dir=out))
    print(directory,flush=True)
    save(directory,'bed',dict(**source,**result,proof=data['proof'],quick=quick))
    with gzip.open(directory/'bed.json.gz','xt',encoding='utf8') as f:
        json.dump(support,f,allow_nan=False,separators=(',',':'))
    print(json.dumps(result,allow_nan=False),flush=True)
    if not quick:
        report,rows,events=run(data,project)
        detail=audit(directory,report,rows,events)
        for name,value in [('summary',report),('detail',detail),('rows',rows),('events',events),('control',controls)]:
            save(directory,name,value)
        assess(directory,take,proof)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('take',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('--mode',choices=['bed','clearance','actor'],default='bed')
    cli.add_argument('--floor-only',action='store_true')
    args=cli.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    execute(args.take,args.out,args.mode,args.floor_only)
