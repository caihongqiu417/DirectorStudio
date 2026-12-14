"""Condense full runs. Accepting an internally consistent measurement does not certify a shot."""
import argparse
import json
from math import hypot, degrees, atan2, isclose
from pathlib import Path


def verify(ok, why):
    if not ok:
        raise ValueError(why)


def periods(times, step):
    output=[]
    for t in sorted(times):
        if output and isclose(t-output[-1][1],step,abs_tol=1.e-8):
            output[-1][1]=t
        else:
            output.append([t,t])
    return output


def audit(directory, report, rows, events):
    verify(not report['quick'],'需要完整采样，不能用快速复核作正式结果')
    ratio=report['hz']/report['fps']
    verify(ratio.is_integer() and ratio>0,'需要整数倍的子步频率')
    count=int(ratio)
    length=report['frames']['samples']
    verify(len(rows)==(length-1)*count+1==report['sampled']['samples'],'存在漏帧或多余帧')
    anchors={}
    for event in events:
        verify(abs(event['residualMM'])<.1,'箱面受力点不符')
        i=round(event['timeFrame']*count)
        verify(0<i<len(rows) and isclose(i/count,event['timeFrame']),'冲量时间不对应子步')
        key=(i,event['joint'])
        anchors[key]=anchors.get(key,0.)+event['impulse']
    for i,row in enumerate(rows):
        verify(isclose(row['timeFrame'],i/count) and row['endpoint']==(i%count==0),'时间与步号不符')
        verify(row['differentFaces']==0,'面级算法不一致')
        verify(min(row['bones'].values())==row['gapMM'],'骨段与全身间隙不符')
        for joint,value in row['impulse'].items():
            verify(abs(anchors.pop((i,joint),0.)-value)<1.e-5,'冲量与实际受力点合计不符')
    verify(not anchors,'多余受力点')
    result=dict(folder=directory.name,source=report['source'],proof=report['proof'],hz=report['hz'],
                frames=length,samples=len(rows),travelMM=hypot(*report['travelXZMM']),
                travelXZMM=report['travelXZMM'],framePeak=report['frames']['closest'],
                allPeak=report['sampled']['closest'],penetration=report['sampled']['intervals'],
                kneeMM=report['minKneeMM'],soles=report['soles'],
                crossing={k:periods(v,1/count) for k,v in report['crossings'].items()})
    r=report['impulses']
    result['contact']={k:v for k,v in r.items() if k not in ('peakImpulse','maxSeparation')}
    result['byJoint']={}
    for joint in sorted(set(e['joint'] for e in events)):
        active=[e for e in events if e['joint']==joint]
        times=set(e['timeFrame'] for e in active)
        separated=set(e['timeFrame'] for e in active if min(e[m]['proxyBoneGapMM'] for m in ('start','end'))>0)
        peak=max(active,key=lambda e:e['impulse'])
        result['byJoint'][joint]=dict(loaded=periods(times,1/count),separated=periods(separated,1/count),
            impulse=sum(e['impulse'] for e in active), peak=peak['impulse'], peakTime=peak['timeFrame'],
            peakDistanceMM=[peak[k]['directMM'] for k in ('start','end')])
    result['warnings']=[]
    if not events:
        result['warnings'].append('未发现有效受力点')
    if result['allPeak']['gapMM']<0:
        result['warnings'].append('演员网格进入箱体')
    if any(x['separated'] for x in result['byJoint'].values()):
        result['warnings'].append('有冲量时对应部位在子步前后均有间隙')
    if any(s['minGap']['mm']<0 for s in result['soles'].values()):
        result['warnings'].append('鞋底穿地')
    if result['crossing']:
        result['warnings'].append('存在两腿网格交线，需与原版比较')
    return result


def load(directory):
    return audit(directory,*(json.loads((directory/(key+'.json')).read_bytes()) for key in ('summary','rows','events')))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('directories',type=Path,nargs='+')
    args=p.parse_args()
    reports=[load(d) for d in args.directories]
    a,b=reports[0]['travelXZMM']
    for report in reports:
        x,z=report['travelXZMM']
        report['angleFromFirstDeg']=degrees(atan2(abs(a*z-b*x),a*x+b*z)) if hypot(a,b)*hypot(x,z)>0 else None
    print(json.dumps(reports,ensure_ascii=False,indent=2,allow_nan=False))
