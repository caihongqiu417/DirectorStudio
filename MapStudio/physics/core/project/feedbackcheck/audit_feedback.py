"""Independent whole-skin check on a fixed SDK rigid-body replay."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import mkdtemp

import numpy as np

from skin import Skin, GLB, rotation

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent/'boxcheck'))
sys.path.insert(0, str(here.parent/'solecheck'))
from geometry import measure_local, signed, raw_intersections
from check import mm, require, Surface, foot_row, summarize, digest


def capture(prefix, names, data, take):
    meta = json.loads(prefix.with_suffix('.json').read_bytes())
    raw = np.memmap(prefix.with_suffix('.bin'), mode='r', dtype='<f4').reshape(meta['frames'], -1, 3)
    offset, parts = len(names), {}
    for p in meta['parts']:
        parts[p['id']] = raw[:, offset:offset+p['count']], np.array(p['triangles']).reshape(-1, 3)
        offset += p['count']
    require(raw.shape[1]==offset and len(raw)==len(data['frames']), '回采布局不一致')
    ground = {}
    for g in take['metadata']['port']['geometry']:
        v, f = parts[g['id']]
        require(len(f)==g['triangles'] and (v==v[0]).all(), '地面不匹配')
        ground[g['id']] = v[0, f].astype(float)
    return Surface(ground), parts


def shape_gap(point, shapes):
    def gap(s):
        a, b = np.array(s['a']), np.array(s['b'])
        d = b-a
        t = np.clip((point-a)@d/max(d@d, 1.e-20), 0., 1.)
        return mm(point-a-t*d)-1000*s['radius']
    return min(map(gap, shapes))


def proxy_rows(frame, pose):
    result = {}
    for proxy in frame['proxies']:
        joint = proxy['joint']
        end = proxy.get('end',joint)
        if not joint.endswith(('Hand','Shin','Foot')):
            continue
        a = np.array(pose[joint])
        b = np.array(pose[end])
        result[joint] = {k:proxy[k] for k in ('centreErrorMM','startErrorMM','endErrorMM','gapMM','impulse')}
        result[joint].update(feedbackCentreErrorMM=mm((a+b)*.5-proxy['centre']),
                             feedbackStartErrorMM=mm(a-proxy['shapes'][0]['a']),
                             feedbackEndErrorMM=mm(b-proxy['shapes'][0]['b']))
    return result


def check_surface(skin, crate, vertices, pos, tick, step, velocity, size, detail):
    basis = rotation(pos['rotation'])
    centre = np.array(pos['position'])
    half = np.array(size)*.5
    points = (vertices-centre) @ basis
    tri = points[skin.faces]
    gaps, witness, top = measure_local(tri, half, skin.group)
    worst = int(gaps.argmin())
    by_bone = {}
    for name, group in skin.by_group.items():
        k = int(group[gaps[group].argmin()])
        by_bone[name] = (gaps[k]*1000, k)
    result = dict(tick=tick, step=step, timeFrame=velocity, gapMM=gaps[worst]*1000,
                  bone=str(skin.names[skin.group[worst]]), face=worst,
                  impulse=pos['impulses'], penetrations={k:x for k,(x,_) in by_bone.items() if x<0})
    # Track gaps at both ends of every loaded substep, even when another
    # body part is closer than the one transmitting the recorded impulse.
    result['visibleLegMM'] = {s:min(by_bone[s+j][0] for j in ('Thigh','Shin','Foot'))
                              for s in ('Left','Right')}
    if gaps[worst] < .00005 or detail:
        pairs = raw_intersections(tri, crate.vertices[crate.faces])
        result['pairs'] = len(pairs)
        result['differentFaces'] = len({p[0] for p in pairs} ^ set(np.flatnonzero((gaps<0)&(top>0)).tolist()))
        if detail or gaps[worst]<0:
            result['pointXYZ'] = (witness[worst] @ basis.T+centre).tolist()
    if not detail:
        return result
    result['bones'] = {k:v[0] for k,v in by_bone.items()}
    result['witnesses'] = {}
    for name,(gap, index) in by_bone.items():
        if gap > 20:
            continue
        point = witness[index] @ basis.T+centre
        result['witnesses'][name] = dict(face=index, xyz=point.tolist(), gapMM=gap,
                      minVertexHereMM=signed(tri[index], half).min()*1000)
    return result


def complete_frame(record, f, sk, pose):
    proxies = {p['joint']:p for p in f['proxies']}
    record['proxies'] = proxy_rows(f, pose)
    for bone, hit in record['witnesses'].items():
        # There is no dedicated thigh collider in the current rig. Identify
        # the knee-end proxy explicitly as a reference, never as a thigh body.
        key = bone if bone in proxies else bone.replace('Thigh','Shin')
        if key in proxies:
            hit['direct'] = key==bone
            hit['reference'] = key
            hit['outsideProxyMM'] = shape_gap(np.array(hit['xyz']), proxies[key]['shapes'])
            hit['toProxyCentreMM'] = mm(np.array(hit['xyz'])-proxies[key]['centre'])
    record['referenceErrorsMM'] = {k:mm(np.array(v)-f['original'][k]) for k,v in pose.items()}
    record['kneeSeparationMM'] = mm(np.array(pose['LeftShin'])-pose['RightShin'])
    record['boneLengthChangeMM'] = {}
    for i, p in enumerate(sk.parent):
        if p<0:
            continue
        a,b = sk.bones[p], sk.bones[i]
        record['boneLengthChangeMM'][b] = mm(np.array(pose[a])-pose[b])-mm(np.array(f['original'][a])-f['original'][b])


def contact_summary(rows):
    closest = min(rows, key=lambda x:x['gapMM'])
    def brief(r):
        return {k:r[k] for k in ('tick','step','timeFrame','bone','face','gapMM','pairs') if k in r}
    hits = [r for r in rows if r['gapMM']<0]
    active = []
    previous = False
    for row in rows:
        if row['gapMM']<0:
            if not previous:
                active.append([row['timeFrame']]*2)
            else:
                active[-1][-1] = row['timeFrame']
        previous = row['gapMM']<0
    return dict(samples=len(rows), inside=len(hits), closest=brief(closest), intervals=active,
                differentFaces=sum(r.get('differentFaces',0) for r in rows),
                crossedPairs=sum(r.get('pairs',0) for r in hits),
                first=brief(hits[0]) if hits else None,last=brief(hits[-1]) if hits else None)


def loaded_samples(observations):
    events = []
    for prev, now in zip(observations, observations[1:]):
        for joint, impulse in now['impulse'].items():
            if impulse<=1.e-7 or not joint.endswith(('Shin','Foot')):
                continue
            side = 'Left' if joint.startswith('Left') else 'Right'
            gap = [s['visibleLegMM'][side] for s in (prev,now)]
            events.append(dict(joint=joint,impulse=impulse,timeFrame=now['timeFrame'],
                               gapStartMM=gap[0],gapEndMM=gap[1],smallerGapMM=min(gap)))
    return events


def combined_report(data, rows, observations):
    report = {k:data[k] for k in ('source','candidate','id','boxId','hz','fps','correctedMM','actorAsset')}
    report['trajectory'] = digest(json.dumps([f['box'] for f in data['frames']],sort_keys=True).encode())
    report['frames'] = contact_summary(rows)
    report['sampled'] = contact_summary(observations)
    report['perBone'] = {}
    hits = loaded_samples(observations)
    report['loaded'] = dict(samples=len(hits), totalImpulse=sum(h['impulse'] for h in hits),
        positiveAtBothEnds=sum(1 for h in hits if h['smallerGapMM']>0),
        maxSeparation=max(hits,key=lambda h:h['smallerGapMM'],default=None),
        minSeparation=min(hits,key=lambda h:h['smallerGapMM'],default=None))
    report['proxies'] = {}
    for name in rows[0]['bones']:
        first = min(rows,key=lambda r:r['bones'][name])
        by = [(r['timeFrame'],r['penetrations'][name]) for r in observations if name in r['penetrations']]
        report['perBone'][name] = dict(frameGapMM=first['bones'][name],tick=first['tick'],
            frameHits=[r['tick'] for r in rows if r['bones'][name]<0], allSamplesInside=len(by),
            worstSubframe=min(by,key=lambda r:r[1]) if by else None)
    for name in rows[0]['proxies']:
        result = {}
        for field in rows[0]['proxies'][name]:
            pick = min if field=='gapMM' else max
            r = pick(rows, key=lambda x:x['proxies'][name][field])
            result[field] = dict(tick=r['tick'],value=r['proxies'][name][field])
        result['impulseFrames'] = [r['tick'] for r in rows if r['proxies'][name]['impulse']>1.e-7]
        report['proxies'][name] = result
    nearest = min(rows,key=lambda r:r['kneeSeparationMM'])
    report['closestKneesMM'] = dict(tick=nearest['tick'],value=nearest['kneeSeparationMM'])
    report['boneLengthMaxErrorMM'] = max(abs(x) for r in rows for x in r['boneLengthChangeMM'].values())
    report['sameBoxTrack'] = True if data['candidate'] else None
    report['rejectForPenetration'] = report['sampled']['inside']>0
    return report


def evaluate(data, take, prefix=None, calibrate=False):
    skin, box = Skin(data), GLB(data['box'])
    rows, samples, feet = [], [], []
    starts = {'Left':{}, 'Right':{}}
    skeleton_error = skin_error = box_error = 0.
    if prefix:
        surface, parts = capture(prefix, skin.bones, data, take)
        if calibrate:
            player, f = parts[data['id']]
            require(np.array_equal(np.sort(skin.faces,1),np.sort(f,1)), '演员三角形不符')
            native_box = parts[data['boxId']][0]
        boots = {}
        for side in starts:
            fi = skin.by_group[side+'Foot']
            vi = np.unique(skin.faces[fi])
            boots[side] = vi, fi, np.searchsorted(vi, skin.faces[fi])
        rig = take['systems']['actors']['tracks'][data['id']]['rig']
        radii = {k:rig[k]*1000 for k in ('heel','toe')}
    for frame in data['frames']:
        t = frame['tick']
        poses = frame['substeps']
        count = len(poses)
        meshes, joints = skin.poses(t,count)
        skeleton_error = max(skeleton_error, mm(joints[-1]-skin.target[t]).max())
        size = frame['box']['size']
        require(np.allclose(np.abs(box.vertices)*2,size,atol=1.e-6), '箱体尺寸变化')
        if prefix and calibrate:
            skin_error = max(skin_error, mm(meshes[-1]-player[t]).max())
            corners = box.vertices@rotation(poses[-1]['rotation']).T+poses[-1]['position']
            box_error = max(box_error, mm(corners[:, None]-native_box[t]).min(1).max())
        for s, state in enumerate(poses, start=1):
            if t==0 and s<count:
                continue
            time = 0. if t==0 else t-1+s/count
            row = check_surface(skin,box,meshes[s-1],state,t,s,time,size,s==count)
            samples.append(row)
            if s==count:
                complete_frame(row,frame,skin,frame['joints'])
                rows.append(row)
        if prefix:
            for side, boot in boots.items():
                ji = [skin.bones.index(side+k) for k in ('Foot','Toes')]
                window = next((w for w in data['supports'] if w['side']==side and w['start']<=t<=w['end']),None)
                target = np.array([frame['original'][skin.bones[k]] for k in ji])
                feet.append(dict(side=side,**foot_row(t,meshes[-1,boot[0]],boot,joints[-1,ji],target,
                                                      radii,surface,window,starts[side])))
    require(skeleton_error<.01,'GLB 骨骼与输入不一致')
    report = combined_report(data,rows,samples)
    report['jointReconstructionErrorMM'] = skeleton_error
    if calibrate:
        require(skin_error<.02 and box_error<.02,'播放器回采校准失败')
        report['calibration'] = dict(skinMaxMM=skin_error,boxMaxMM=box_error)
    if feet:
        report['support'] = summarize([f for f in feet if f['support']])
        report['ground'] = summarize(feet)
    return report, rows, [s for s in samples if 'bones' not in s], feet


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('take',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--feedback',type=Path)
    parser.add_argument('--terrain',type=Path,help='Static ground from a Player capture prefix')
    parser.add_argument('--calibrate',action='store_true')
    args = parser.parse_args()
    require(not args.calibrate or args.terrain is not None,'校准需要 Player 回采前缀')
    cmd = ['node',str(here/'sample.mjs'),str(args.take)]
    if args.feedback:
        cmd.append(str(args.feedback))
        payload = args.feedback.read_bytes()
    data = json.loads(subprocess.check_output(cmd))
    if args.feedback:
        require(payload == args.feedback.read_bytes(),'核验期间输入变化，请重试')
    take = json.loads(args.take.read_bytes())
    report, rows, sub, feet = evaluate(data,take,args.terrain,args.calibrate)
    args.out.mkdir(exist_ok=True,parents=True)
    out = Path(mkdtemp(prefix='check-',dir=args.out))
    if args.feedback:
        with (out/'input.json').open('xb') as f:
            f.write(payload)
    observed = sorted(rows+sub,key=lambda s:s['timeFrame'])
    for name,obj in [('report',report),('frames',rows),('intermediate',sub),('feet',feet),
                     ('loaded',loaded_samples(observed))]:
        if obj:
            with (out/(name+'.json')).open('x',encoding='utf8') as f:
                json.dump(obj,f,allow_nan=False,indent=2 if name=='report' else None)
    print(out)
    print(json.dumps({k:report[k] for k in ('frames','sampled','closestKneesMM','boneLengthMaxErrorMM','calibration') if k in report}))
    print('bytes',sum(x.stat().st_size for x in out.glob('*')))


if __name__=='__main__':
    main()
