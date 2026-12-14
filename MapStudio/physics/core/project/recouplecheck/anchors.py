"""Measure actual box material points against the actor at a rigid substep."""
from pathlib import Path
import sys
import numpy as np

here = Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'feedbackcheck'))
from audit_feedback import Skin, GLB, rotation, check_surface, mm, require
from geometry import dot


def nearest_point(point,tri):
    """The closest point is either on one edge or an interior projection."""
    p = np.asarray(point,float)
    # Nearest vertex distance bounds the search before the nonvertex checks.
    d = tri-p
    radius2 = dot(d,d).min()
    bound = np.maximum(0., np.maximum(d.min(1),-d.max(1)))
    ids = np.flatnonzero(dot(bound,bound)<=radius2+1.e-15)
    q = d[ids]
    a = q.reshape(-1,3)
    e = (np.roll(q,-1,axis=1)-q).reshape(-1,3)
    t = np.clip(-dot(a,e)/np.maximum(dot(e,e),1.e-30),0,1)
    near = a+t[:, None]*e
    squared = dot(near,near)
    edge = squared.argmin()
    best, selected, witness = squared[edge], ids[edge//3], near[edge]
    a,b,c = q.transpose(1,0,2)
    u,v = b-a,c-a
    n = np.cross(u,v)
    denom = dot(n,n)
    s,t = dot(np.cross(-a,v),n),dot(np.cross(u,-a),n)
    active = (denom>1.e-30)&(s>=0)&(t>=0)&(s+t<=denom)
    delta = dot(a,n)/np.maximum(denom,1.e-30)
    plane = np.where(active,delta**2*denom,np.inf)
    j = plane.argmin()
    if plane[j]<best:
        best, selected, witness = plane[j], ids[j], n[j]*delta[j]
    return int(selected),np.sqrt(best)*1.e3,p+witness


def group_for(joint):
    for side in ('Left','Right'):
        if joint in (side+'Foot',side+'Shin',side+'Thigh'):
            return [side+'Foot',side+'Shin',side+'Thigh']
    return [joint]


def anchor_end(skin, xyz, pose, local, joint, gaps):
    anchor = np.asarray(local)@rotation(pose['rotation']).T+pose['position']
    matches = {}
    for part in group_for(joint):
        faces = skin.by_group[part]
        i,d,q = nearest_point(anchor, xyz[skin.faces[faces]])
        matches[part] = {'distanceMM':d, 'face':int(faces[i]), 'xyz':q.tolist()}
    name = min(matches,key=lambda p:matches[p]['distanceMM'])
    return dict(anchorXYZ=anchor.tolist(),proxyBoneGapMM=gaps[joint],
                limbGapMM=min(gaps[j] for j in matches),directMM=matches[joint]['distanceMM'],
                nearbyBone=name,**matches[name])


def anchor_events(skin, step, data, previous, mesh, current):
    result = []
    if previous is None:
        require(not step['hits'],'首帧没有前置表演，不能可靠核对初始冲量')
        return result
    old_mesh,old_gaps = previous
    for hit in step['hits']:
        if hit['impulse']<=1.e-7:
            continue
        bone = hit['joint']
        args = hit['local'],bone
        start = anchor_end(skin,old_mesh,step['before'],*args,old_gaps)
        end = anchor_end(skin,mesh,step,*args,current)
        result.append(dict(**hit,timeFrame=data['timeFrame'],tick=data['tick'],step=data['step'],
            start=start,end=end,smallerDistanceMM=min(start['distanceMM'],end['distanceMM']),
            smallerSignedGapMM=min(start['limbGapMM'],end['limbGapMM'])))
    return result


def event_summary(events):
    summary = dict(points=len(events),scalarImpulse=sum(e['impulse'] for e in events),
                   proxySteps=0,separatedSteps=0,directSeparatedSteps=0,directSeparations=[])
    if not events:
        return summary
    rows = np.array([[e['impulse'], e['smallerDistanceMM'], e['smallerSignedGapMM'],
                      min(e['start']['directMM'],e['end']['directMM'])] for e in events])
    weight,distance,gap,direct = rows.T
    by_step = {(e['timeFrame'],e['joint']) for e in events}
    direct_gaps = {}
    for e in events:
        a,b = e['start']['proxyBoneGapMM'],e['end']['proxyBoneGapMM']
        if min(a,b)>0:
            key=e['timeFrame'],e['joint']
            record=direct_gaps.setdefault(key,dict(timeFrame=e['timeFrame'],joint=e['joint'],
                                                   startMM=a,endMM=b,impulse=0.))
            record['impulse']+=e['impulse']
    summary.update(first=events[0]['timeFrame'],last=events[-1]['timeFrame'],proxySteps=len(by_step),
        directSeparatedSteps=len(direct_gaps),directSeparations=list(direct_gaps.values()),
        separatedSteps=len({(e['timeFrame'],e['joint']) for e in events if e['smallerSignedGapMM']>0}),
        minAnchorMM=distance.min(),maxAnchorMM=distance.max(),medianAnchorMM=np.median(distance),
        weightedAnchorMM=np.average(distance,weights=weight),weightedDirectMM=np.average(direct,weights=weight),
        peakImpulse=events[weight.argmax()],maxSeparation=events[gap.argmax()],
        within={str(m):dict(count=int((distance<=m).sum()),fraction=weight[distance<=m].sum()/weight.sum())
                for m in (1,3,5,10,20,50)})
    return summary
