"""Check left vs right leg face intersections on the same sampled GLB poses."""
import argparse
import json
from pathlib import Path
import subprocess
from tempfile import mkdtemp

import numpy as np

from audit_feedback import Skin, here, mm, raw_intersections


def limb_pairs(skin, xyz, arms=False):
    groups = {}
    for side in ('Left','Right'):
        for joint in (('Thigh','Shin','Foot','UpperArm','Forearm','Hand') if arms else ('Thigh','Shin','Foot')):
            name = side+joint
            ids = skin.by_group[name]
            faces = xyz[skin.faces[ids]]
            lo, hi = faces.min(1), faces.max(1)
            groups[name] = ids, faces, lo, hi, lo.min(0), hi.max(0)
    pairs = {}
    legs = ('LeftThigh','LeftShin','LeftFoot','RightThigh','RightShin','RightFoot')
    for left in (legs if arms else legs[:3]):
        ai,a,alo,ahi,amin,amax = groups[left]
        for right in ([p for p in groups if p not in legs] if arms else legs[3:]):
            bi,b,blo,bhi,bmin,bmax = groups[right]
            if np.any(amax<bmin) or np.any(bmax<amin):
                continue
            ia = np.flatnonzero(((ahi>=bmin) & (alo<=bmax)).all(1))
            ib = np.flatnonzero(((bhi>=amin) & (blo<=amax)).all(1))
            if not len(ia) or not len(ib):
                continue
            hits = raw_intersections(a[ia], b[ib])
            if hits:
                i,j,p,q = max(hits, key=lambda c:mm(c[2]-c[3]))
                pairs[left+'-'+right] = dict(count=len(hits), faces=[int(ai[ia[i]]),int(bi[ib[j]])],
                                             chordMM=mm(p-q),pointXYZ=p.tolist())
    return pairs


def evaluate(data, arms=False):
    skin = Skin(data)
    rows, steps = [], []
    for row in data['frames']:
        tick = row['tick']
        count = len(row['substeps'])
        vertices, poses = skin.poses(tick,count)
        for k,(mesh,pose) in enumerate(zip(vertices,poses), start=1):
            if tick==0 and k<count:
                continue
            p = dict(zip(skin.bones,pose))
            time = tick-1+k/count
            knees = mm(p['LeftShin']-p['RightShin'])
            crossing = limb_pairs(skin, mesh, arms)
            sample = dict(timeFrame=time,kneeMM=knees,crossings=crossing)
            if k==count:
                rows.append(sample)
            steps.append(sample)
    result = dict(source=data['source'], candidate=data['candidate'],asset=data['actorAsset'],arms=arms)
    for name,values in [('frames', rows),('samples',steps)]:
        times = [r['timeFrame'] for r in values if r['crossings']]
        joints = sorted(set(s for r in values for s in r['crossings']))
        result[name] = dict(count=len(values),inside=len(times),first=min(times,default=None),
                            last=max(times, default=None),jointPairs=joints,
                            minKnee=min(values,key=lambda r:r['kneeMM'])['kneeMM'])
    return result,steps


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('take',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--feedback',type=Path)
    p.add_argument('--arms',action='store_true',help='Measure arm-to-leg crossings instead of left-to-right legs.')
    args=p.parse_args()
    cmd = ['node',str(here/'sample.mjs'),str(args.take)]
    if args.feedback:
        cmd.append(str(args.feedback))
    data=json.loads(subprocess.check_output(cmd))
    summary, rows = evaluate(data, args.arms)
    args.out.mkdir(exist_ok=True,parents=True)
    out=Path(mkdtemp(prefix='arms-' if args.arms else 'legs-',dir=args.out))
    for key,obj in [('summary',summary),('crossings',rows)]:
        with (out/(key+'.json')).open('x',encoding='utf8') as f:
            json.dump(obj,f,allow_nan=False)
    print(out)
    print(json.dumps(summary))
