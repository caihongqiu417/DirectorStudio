"""Replay a recoupled take, verify the submitted pose, inspect surfaces and contacts."""
import argparse
import os

for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','NUMEXPR_NUM_THREADS','OMP_NUM_THREADS','BLIS_NUM_THREADS'):
    os.environ[key]='1'

import json
from pathlib import Path
import subprocess
from tempfile import mkdtemp
import numpy as np

from anchors import here, Skin, GLB, rotation, check_surface, mm, require, anchor_events, event_summary
from audit_feedback import contact_summary
from check import Surface, under, exact, cross
from legs import limb_pairs


def ground_data(take):
    scene = take['systems']['scene']['scene']
    ground = {}
    for g in take['metadata']['port']['geometry']:
        body, = [b for b in scene['bodies'] if b['id']==g['id']]
        require(body['id'] not in take.get('dynamicIds',[]) and body['geometry']==g['excerpt'],'地面不匹配')
        mesh = scene['meshes'][body['geometry']]
        rows = []
        for primitive in mesh['primitives']:
            v = np.array(primitive['positions']).reshape(-1,3)
            faces = np.array(primitive['indices']).reshape(-1,3)
            world = (v*body['scale'])@rotation(body['rotation']).T+body['position']
            rows.append(world[faces])
        ground[body['id']] = np.concatenate(rows)
        require(len(ground[body['id']])==g['triangles'],'地面三角形不匹配')
    return Surface(ground)


class Sole:
    def __init__(self,skin,take):
        self.ground = ground_data(take)
        self.windows = take['metadata']['grade']['supports']
        self.parts,self.first = {},{}
        for side in ('Left','Right'):
            fi = skin.by_group[side+'Foot']
            vi = np.unique(skin.faces[fi])
            self.parts[side] = vi,fi,np.searchsorted(vi,skin.faces[fi])

    def sample(self,xyz,time):
        result={}
        for side,(vi,fi,faces) in self.parts.items():
            p = xyz[vi]
            idx,g = self.ground.local(p)
            up = abs(cross((g[:,1]-g[:,0])[:,[0,2]],(g[:,2]-g[:,0])[:,[0,2]]))>1.e-14
            idx,g = idx[up],g[up]
            gaps = under(p,g)
            require(np.isfinite(gaps).any(1).all(),'鞋底超出可核实地面')
            hit = exact(p,vi,fi,faces,g,gaps)
            floor,face=self.ground.refs[idx[hit['floorFace']]]
            row=dict(gapMM=hit['gapMM'],floor=floor,floorFace=face,shoeFace=hit['shoeFace'])
            for w in self.windows:
                if w['side']!=side or not w['start']<=time<=w['end']:
                    continue
                if time==w['start']:
                    band=gaps.min(1)<=gaps.min()+.0005
                    self.first[side]=band,p[band]
                band,start=self.first[side]
                row.update(support=True,driftMM=mm((p[band]-start)[:,[0,2]]).max())
                break
            result[side]=row
        return result


def reduced_foot(rows,name):
    key=lambda r:r['ground'][name]
    support=[r for r in rows if key(r).get('support')]
    require(support,'没有有效承重时段')
    def at(series,field,op):
        r=op(series,key=lambda s:key(s)[field])
        return dict(mm=key(r)[field],timeFrame=r['timeFrame'])
    frames=[r for r in rows if r['endpoint']]
    return dict(minGap=at(rows,'gapMM',min),minFrameGap=at(frames,'gapMM',min),
                maxSupportGap=at(support,'gapMM',max),maxDrift=at(support,'driftMM',max),
                maxFrameDrift=at([s for s in support if s['endpoint']],'driftMM',max))


def run(data,take,quick=False):
    skin=Skin(data)
    box=GLB(data['box'])
    soles=None if quick else Sole(skin,take)
    rows,events=[],[]
    previous=None
    maxerr=0.
    centres=np.array([f['box']['position'] for f in data['frames']])
    for f in data['frames']:
        t=f['tick']
        steps=f['substeps']
        count=len(steps)
        meshes,joints=skin.poses(t,count)
        maxerr=max(maxerr,mm(joints[-1]-skin.target[t]).max())
        size=f['box']['size']
        require(np.allclose(np.abs(box.vertices)*2,size,atol=1.e-6),'箱体尺寸变化')
        for i,step in enumerate(steps):
            if not t and i+1<count:
                continue
            end=i+1==count
            time=0. if not t else t-1+(i+1)/count
            # A quick pass still includes every loaded step and its beginning.
            if quick and not end and not step['hits'] and not steps[i+1]['hits']:
                previous=None
                continue
            xyz=meshes[i]
            row=check_surface(skin,box,xyz,step,t,i+1,time,size,True)
            if step['hits']:
                events.extend(anchor_events(skin,step,row,previous,xyz,row['bones']))
            previous=xyz,row['bones']
            row['endpoint']=end
            row['kneeMM']=mm(joints[i,skin.bones.index('LeftShin')]-joints[i,skin.bones.index('RightShin')])
            if soles:
                row['ground']=soles.sample(xyz,time)
                row['crossings']={k:v['count'] for k,v in limb_pairs(skin,xyz).items()}
            if not end:
                row.pop('witnesses')
            rows.append(row)
    require(maxerr<.01,'拟合骨架与求解记录不符')
    frames=[r for r in rows if r['endpoint']]
    report={k:data[k] for k in ('source','proof','id','boxId','fps','hz','actorAsset')}
    report.update(quick=quick,boneReconstructionMM=maxerr,frames=contact_summary(frames),
        sampled=contact_summary(rows),impulses=event_summary(events),
        travelXZMM=((centres[-1]-centres[0])[[0,2]]*1000).tolist(),
        minKneeMM=min(r['kneeMM'] for r in rows),perBone={})
    for name in skin.by_group:
        closest=min(rows,key=lambda r:r['bones'][name])
        report['perBone'][name]=dict(timeFrame=closest['timeFrame'],gapMM=closest['bones'][name],
            frames=[r['tick'] for r in frames if r['bones'][name]<0])
    if soles:
        report['soles']={s:reduced_foot(rows,s) for s in ('Left','Right')}
        pairs=sorted({k for r in rows for k in r['crossings']})
        report['crossings']={k:[r['timeFrame'] for r in rows if k in r['crossings']] for k in pairs}
    return report,rows,events


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('take',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--proof',type=Path)
    parser.add_argument('--quick',action='store_true')
    args=parser.parse_args()
    os.environ['UV_THREADPOOL_SIZE']='1'
    cmd=['node','--v8-pool-size=1',str(here/'probe.mjs'),str(args.take)]
    if args.proof:
        cmd.append(str(args.proof))
    data=json.loads(subprocess.check_output(cmd))
    report,rows,events=run(data,json.loads(args.take.read_bytes()),args.quick)
    args.out.mkdir(parents=True,exist_ok=True)
    directory=Path(mkdtemp(prefix='quick-' if args.quick else 'audit-',dir=args.out))
    print(directory)
    print(json.dumps(dict(closest=report['sampled']['closest'],inside=report['sampled']['inside'],
        impulse=report['impulses']['scalarImpulse'],anchorMM=report['impulses'].get('weightedAnchorMM'),
        minKneeMM=report['minKneeMM'],soles=report.get('soles'),travel=report['travelXZMM'])))
    for name,obj in [('summary',report),('rows',rows),('events',events)]:
        with (directory/(name+'.json')).open('x',encoding='utf-8') as fp:
            json.dump(obj,fp,allow_nan=False,separators=(',',':'))


if __name__=='__main__':
    main()
