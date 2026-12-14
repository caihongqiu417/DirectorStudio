"""Consecutive physics intervals and independent, deliberately separate filters."""
from collections import defaultdict
from math import sqrt


def spans(series,hz,fps):
    # i marks the interval ((i-1)/hz, i/hz]. Never bridge an empty interval.
    periods=[]
    values=[v for v in series.values() if v>0]
    for i in sorted(k for k,v in series.items() if v>0):
        if not periods or periods[-1][1]+1!=i:
            periods.append([i,i])
        else:
            periods[-1][1]=i
    longest=max(periods,key=lambda p:p[1]-p[0],default=None)
    steps=longest[1]-longest[0]+1 if longest else 0
    gap=max((c-b-1 for (_,b),(c,_) in zip(periods,periods[1:])),default=0)
    count=len(values)
    equivalent=sum(values)**2/sum(v**2 for v in values) if count else 0.
    return dict(ranges=[[a*fps/hz,b*fps/hz] for a,b in periods],steps=count,impulse=sum(values),
                maxGapSteps=gap,longest=longest,longestMS=steps*1000/hz,activeMS=count*1000/hz,
                effectiveMS=equivalent*1000/hz)


def supported(row):
    ground=row['ground'].values()
    return all(f['gapMM']>=0 for f in ground) and any(
        f.get('support') and f['gapMM']<=1 and f['driftMM']<=1 for f in ground)


def measures(rows,events,hz,fps,mass,gravity,weight_fraction=.1,anchor_mm=5.,depth_mm=10.):
    if not hz>=fps>0 or hz%fps or mass<=0 or not 0<weight_fraction<=1 or anchor_mm<0 or depth_mm<0:
        raise ValueError('频率、质量或测量参数不合法')
    threshold=weight_fraction*mass*sqrt(sum(v*v for v in gravity))/hz
    if not threshold>0:
        raise ValueError('此项测量需要非零重力')
    groups=defaultdict(list)
    for e in events:
        i=round(e['timeFrame']*hz/fps)
        if not 0<i<len(rows) or abs(e['timeFrame']-i*fps/hz)>1.e-7:
            raise ValueError('受力时间与子步不一致')
        groups[i,e['joint']].append(e)
    cells=[]
    for (i,j),points in sorted(groups.items()):
        prev,end=rows[i-1],rows[i]
        a,b=prev['bones'][j],end['bones'][j]
        def distance(e):
            # A close point at one endpoint and penetration only at the other
            # must not be combined to manufacture a contact.
            return min((e[s]['directMM'] for s,g in [('start',a),('end',b)] if g<=0),default=float('inf'))
        for e in points:
            if e['start']['proxyBoneGapMM']!=a or e['end']['proxyBoneGapMM']!=b:
                raise ValueError('受力部位的表面记录不一致')
        load=sum(e['impulse'] for e in points)
        near=sum(e['impulse'] for e in points if distance(e)<=anchor_mm)
        match=sum(e['impulse']*min(e['start']['directMM'],e['end']['directMM']) for e in points)/load
        bounded=near if min(prev['gapMM'],end['gapMM'])>=-depth_mm else 0.
        cells.append(dict(index=i,frame=i*fps/hz,joint=j,impulse=load,near=near,bounded=bounded,
                          backed=bounded if supported(prev) and supported(end) else 0.,
                          separated=load if min(a,b)>0 else 0.,gapMM=[a,b],anchorMM=match,
                          crossings=sorted(set(prev['crossings'])|set(end['crossings']))))
    def describe(active):
        def window(key,minimum=0):
            values=defaultdict(float)
            for item in active:
                values[item['index']]+=item[key]
            return spans({i:v for i,v in values.items() if v>=minimum},hz,fps)
        return dict(any=window('impulse'),light=window('impulse',threshold*.5),
                    loaded=window('impulse',threshold),strong=window('impulse',threshold*2),
                    separated=window('separated'),near=window('near',threshold),
                    bounded=window('bounded',threshold),backed=window('backed',threshold))
    report=dict(cutoffNs=threshold,weightFraction=weight_fraction,anchorMM=anchor_mm,depthMM=depth_mm,
                byJoint={},all=describe(cells))
    for j in sorted({r['joint'] for r in cells}):
        report['byJoint'][j]=describe([r for r in cells if r['joint']==j])
    return report,cells


def joint_windows(cells,rows,hz,fps,threshold):
    """Demand every active point, both planted and non-crossing, in one run."""
    by_time=defaultdict(list)
    for c in cells:
        by_time[c['index']].append(c)
    values={}
    reasons=defaultdict(dict)
    for i,hits in sorted(by_time.items()):
        a,b=rows[i-1],rows[i]
        impulse=sum(c['impulse'] for c in hits)
        failures=[]
        if impulse<threshold:
            failures.append('light')
        if any(c['separated'] for c in hits):
            failures.append('separated')
        if any(c['near']<c['impulse']-1.e-12 for c in hits):
            failures.append('offSurface')
        if not (supported(a) and supported(b)):
            failures.append('support')
        if a['crossings'] or b['crossings']:
            failures.append('legCrossing')
        if failures:
            for key in failures:
                reasons[key][i]=impulse
        else:
            values[i]=impulse
    result=dict(failed={k:spans(v,hz,fps)['ranges'] for k,v in reasons.items()})
    for limit in (0,1,3,5,10):
        passed={i:v for i,v in values.items() if min(rows[i-1]['gapMM'],rows[i]['gapMM'])>=-limit}
        result[str(limit)]=spans(passed,hz,fps)
    return result
