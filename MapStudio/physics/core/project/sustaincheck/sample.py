"""Read one SDK take and its matching proof, without starting an engine."""
import argparse
import gzip
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import mkdtemp

here = Path(__file__).resolve().parent
prior = here.parent/'recouplecheck'
sys.path.insert(0,str(prior))
from compare import audit
from review import run, require


def js(path,*args):
    return json.loads(subprocess.check_output(['node','--v8-pool-size=1',str(path),*map(str,args)]))


def save(directory,name,value):
    path=directory/(name+'.json')
    opener=open
    if name in ('rows','events','control'):
        path=path.with_suffix('.json.gz')
        opener=gzip.open
    with opener(path,'xt',encoding='utf8') as f:
        json.dump(value,f,separators=(',',':'),ensure_ascii=False,allow_nan=False)


def sample(take,proof,output):
    project=json.loads(take.read_bytes())
    data=js(prior/'probe.mjs',take,proof)
    control=js(here/'control.mjs',take)
    require(control['source']==data['source'],'重算时工程已改变')
    ratio=data['hz']/data['fps']
    require(ratio.is_integer() and ratio>0,'需要刚体频率是作品帧率的整数倍')
    n=int(ratio)
    motion=[s for f in data['frames'] for s in f['substeps']]
    require(len(motion)==len(control['contact'])==len(control['free'])==len(data['frames'])*n,'不完整子步')
    for s,c in zip(motion,control['contact']):
        require(c['box']==s['position'],'接触对照位置不符')
        for j in set(s['impulses'])|set(c['forces']):
            require(abs(s['impulses'].get(j,0.)-c['forces'].get(j,{}).get('sum',0.))<1.e-5,'法向冲量不符')
    loaded=set(joint for v in control['contact'] for joint in v['forces'])
    for key in ('contact','free'):
        require(not any(s['forces'] for s in control[key][:n]),'起始帧已有冲量，缺少之前的表演')
        control[key]=control[key][n-1:]
        for step in control[key]:
            step['proxies']={k:v for k,v in step['proxies'].items() if k.endswith(('Foot','Shin')) or k in loaded}
    rigid=project['systems']['rigid']
    crate,=[b for b in rigid['bodies'] if b['id']==data['boxId']]
    require(crate['mode']=='dynamic' and crate['mass']>0,'需要已知道具质量')
    control.update(mass=crate['mass'],gravity=rigid.get('gravity',[0,-9.81,0]))
    report,rows,events=run(data,project)
    directory=Path(mkdtemp(prefix='audit-',dir=output))
    detail=audit(directory,report,rows,events)
    for name,value in [('summary',report),('detail',detail),('rows',rows),('events',events),('control',control)]:
        save(directory,name,value)
    return directory


if __name__=='__main__':
    os.environ['UV_THREADPOOL_SIZE']='1'
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('take',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--proof',type=Path)
    p.add_argument('--baseline',type=Path,help='Matched take without the new timing response')
    args=p.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    proof=args.proof or args.take.with_name(args.take.name.removesuffix('.take.json')+'.json')
    directory=sample(args.take,proof,args.out)
    print(directory,flush=True)
    from assess import assess
    assess(directory,args.take,proof,args.baseline)
