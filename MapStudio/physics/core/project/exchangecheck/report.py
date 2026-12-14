"""Measure pose continuity, visible proximity and strict triangle crossings."""
import argparse
from collections import Counter
import gzip
import json
import math
from pathlib import Path
import tempfile
from scan import layout,sample,need,vec,save,distance,sha,Rotation,np


def orientation(v):
    return Rotation.from_quat([v[c] for c in 'xyzw'])


def angle(a,b):
    return math.degrees((a.inv()*b).magnitude())


def joint_pose(s,w,index,previous):
    hand=s['row']['hands'][index]
    prior=previous['row']['hands'][index]
    actor,=[a for a in w['actors'] if a['id']==hand['actor']]
    joints={j['name']:j for j in actor['joints']}
    side=hand['hand']
    wrist=joints[side+'Hand']
    elbow=joints[side+'Forearm']
    need(wrist['position']==hand['wrist'] and wrist['rotation']==hand['rotation']
         and elbow['position']==s['elbows'][index] and elbow['rotation']==hand['forearm'],'World pose mismatch')
    a=vec(hand['wrist'])-vec(elbow['position'])
    b=vec(joints[side+'Middle1']['position'])-vec(hand['wrist'])
    bend=math.degrees(math.atan2(np.linalg.norm(np.cross(a,b)),np.dot(a,b)))
    need(abs(bend-hand['bend'])<.01,('Different middle joint or elbow',w['tick'],index,bend,hand['bend']))
    def turn(h):return orientation(h['forearm']).inv()*orientation(h['rotation'])
    need(angle(turn(hand),orientation(hand['relative']))<.001,'Forearm-relative rotation mismatch')
    return dict(palmStepMm=distance(vec(hand['palm']),vec(prior['palm'])),
        wristStepMm=distance(vec(hand['wrist']),vec(prior['wrist'])),
        elbowStepMm=distance(vec(elbow['position']),vec(previous['elbows'][index])),
        shoulderStepMm=distance(vec(s['shoulders'][index]),vec(previous['shoulders'][index])),
        worldDeg=angle(orientation(hand['rotation']),orientation(prior['rotation'])),
        relativeDeg=angle(turn(hand),turn(prior)),bendDeg=bend,bendStepDeg=abs(bend-prior['bend']))


def pair(a,b):
    return '-'.join(map(str,sorted((a,b))))


def check_flags(results):
    frames=[[] for _ in results]
    intervals=[[] for _ in results[1:]]
    for t,r in enumerate(results):
        need(r['tick']==t and (t!=0 or not r['flags']),'Out of sequence')
        for flag in r['flags']:
            for field,idx,output in [('start',t-1,frames),('between',t-1,intervals),('end',t,frames)]:
                if flag[field]==0:continue
                need(flag[field] in (-1,1) and (field!='end' or t==len(results)-1),'Bad flag')
                output[idx].append(dict(pair=pair(flag['a'],flag['b']),a=flag['i'],b=flag['j'],
                    kinds=[flag['left'],flag['right']],crossed=(flag[field]==1),
                    at=(t-1+flag['t'] if field=='between' and flag[field]==1 else None)))
    def pack(items):
        groups={}
        for f in items:
            item=groups.setdefault(f['pair'],dict(cross=0,uncertain=0,example=None,materials=Counter()))
            key='cross' if f['crossed'] else 'uncertain'
            item[key]+=1
            if f['crossed']:
                item['materials'][' × '.join(f['kinds'])]+=1
                if not item['example']:item['example']=f
        return groups
    return [pack(g) for g in frames],[pack(g) for g in intervals]


def extrema(rows,keys,op=max):
    out={}
    for key in keys:
        r=op(rows,key=lambda r:r[key])
        out[key]=dict(tick=r['tick'],value=r[key])
    return out


def continuity(states,cue,index):
    start=cue['frame']
    held=states[start:]
    ref=held[0]['row']
    first=ref['hands'][index]
    def relative(prop):
        h=prop['hands'][index]
        inv=orientation(h['rotation']).inv()
        return inv.apply(vec(prop['position'])-vec(h['wrist'])),inv*orientation(prop['rotation'])
    lock,turn=relative(ref)
    rows=[]
    for sample_ in held:
        obj=sample_['row']
        hand=obj['hands'][index]
        offset,q=relative(obj)
        rows.append(dict(tick=obj['tick'],receiverMm=distance(vec(first['palm']),vec(hand['palm'])),
                   travelMm=distance(vec(ref['position']),vec(obj['position'])),
                   propDeg=angle(orientation(obj['rotation']),orientation(ref['rotation'])),
                   lockMm=distance(offset,lock),lockDeg=angle(q,turn)))
    return dict(peak=extrema(rows,('receiverMm','travelMm','propDeg','lockMm','lockDeg')),end=rows[-1])


def analyze(job,raw,k):
    source=raw/(k+'.pairs.json.gz')
    info,doc,states,world=sample(job,k)
    cue,order,roles=layout(doc)
    with gzip.open(source,'rt',encoding='utf8') as f:bundle=json.load(f)
    need(bundle['receipt']==info and bundle['schema']=='cine/exchange-pairs@1','Mixed geometry or copied receipt')
    rows=bundle['rows']
    giver,receiver=roles['giver'],roles['receiver']
    transfer=cue['frame']
    hits,swept=check_flags(rows)
    summary=[]
    for t,(s,w,r) in enumerate(zip(states,world['frames'],rows,strict=True)):
        need(s['geometry']==r['geometry'],'Geometry digest mismatch')
        p=states[max(t-1,0)]
        row,prior=s['row'],p['row']
        distances={pair(x['a'],x['b']):x['mm'] for x in r['closest']}
        need(len(distances)==10,'Missing hand or prop')
        for name,entry in hits[t].items():
            if entry['cross']:need(distances[name]==0,'Positive distance despite crossing')
        hands=[]
        for i,h in enumerate(r['hands']):
            pose=joint_pose(s,w,i,p)
            pose.update(tick=t,skinMm=h['skinMm'],padMm=h['padMm'],renderPadMm=h['renderPadMm'],
                  material=next(part['material'] for part in h['parts'] if part['digit']==h['nearest']),
                  guideMm=s['give'] if i==giver else s['take'] if i==receiver else None)
            hands.append(pose)
        summary.append(dict(tick=t,owner=row['owner'],description=row['description'],reachable=row['reachable'],
            positionMm=distance(vec(row['position']),vec(prior['position'])),
            rotationDeg=angle(orientation(prior['rotation']),orientation(row['rotation'])),
            hands=hands,giveMm=distances[pair(giver,4)],takeMm=distances[pair(receiver,4)],
            betweenHandsMm=distances[pair(giver,receiver)],distances=distances,hits=hits[t]))
    after=summary[transfer:]
    before=summary[max(cue['carryStart'],0):transfer]
    need(before and after,'No transition window')
    def outside(records,index):
        return [r['tick'] for r in records if r['hands'][index]['skinMm']>1.5]
    def stats(groups):
        return dict(cross={i:{name:x['cross'] for name,x in gr.items() if x['cross']}
                     for i,gr in enumerate(groups) if any(x['cross'] for x in gr.values())},
                    unresolved=sum(x['uncertain'] for gr in groups for x in gr.values()))
    windows=summary[transfer-1:transfer+2]
    peaks=[extrema([r['hands'][i] for r in summary],['wristStepMm','palmStepMm','worldDeg','relativeDeg','bendDeg','bendStepDeg'])
           for i in range(4)]
    probe=dict(giverPre=[r['tick'] for r in before if r['owner']!=cue['giver']],
               receiverPost=[r['tick'] for r in after if r['owner']!=cue['receiver']],
               premature=[r['tick'] for r in before if r['owner']==cue['receiver']])
    handover=dict(reportFrame=transfer,ownerErrors=probe,receiver=continuity(states,cue,receiver),
            propPeak=extrema(summary,['positionMm','rotationDeg']),manualHandPositionPeak=peaks,
            giverOutside1_5Mm=outside(before,giver),receiverOutside1_5Mm=outside(after,receiver),
            bothOutside1_5Mm=[r['tick'] for r in summary if min(r['giveMm'],r['takeMm'])>1.5],
            maxAfterReceiver=extrema([r['hands'][receiver] for r in after],['skinMm','padMm','guideMm']),
            minHands=extrema(summary,['betweenHandsMm'],min),handOrder=order,roles=roles,
            frameStats=stats(hits),sweepStats=stats(swept),switch=windows)
    if rows[0]['legacy']:
        handover['archive']=dict(exact=sum(r['legacy']['exact'] for r in rows),maxMM=max(r['legacy']['maxMM'] for r in rows))
    return dict(schema='cine/exchange-audit@1',receipt=info,pairDigest=sha(source),summary=handover,rows=summary,swept=swept)


def run(job,raw,target,keys):
    target.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='report-',dir=target))
    print(out,flush=True)
    for k in keys:
        need(k.isascii() and k.isdigit(),'Numeric label required')
        report=analyze(job,raw,k)
        save(out/(k+'.json'),report)
        d=report['summary']
        print(k,d['frameStats'],d['sweepStats'],d.get('archive'),d['receiver'],flush=True)
    return out


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ('job','audit','target'):cli.add_argument(key,type=Path)
    cli.add_argument('keys',nargs='*')
    arg=cli.parse_args()
    run(arg.job,arg.audit,arg.target,arg.keys or ['0','1'])
