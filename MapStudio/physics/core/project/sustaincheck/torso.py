"""Compare two independently measured takes before and after torso response."""
from hashlib import sha256
import argparse
import json
from math import dist,acos,degrees,hypot
from pathlib import Path
from assess import require,retrieve


def read(take,audit):
    b=take.read_bytes()
    proof=take.with_name(take.name.removesuffix('.take.json')+'.json').read_bytes()
    r=retrieve(audit,'summary')
    require(r['source']==sha256(b).hexdigest() and r['proof']==sha256(proof).hexdigest(),'工程或骨架摘要与复核不符')
    return json.loads(b),json.loads(proof)['frames'],r


def compare(before,after):
    src,a,x=before
    dst,b,y=after
    meta=dst['metadata']['sustain']
    require(meta['body']['reference']==x['source'] and src['metadata']['sustain']['phase']==meta['phase']
            and src['systems']==dst['systems'] and x['id']==y['id'] and len(a)==len(b),'未对应同一走位的上身改动')
    def shift(joint):
        ds=[1000*dist(p['joints'][joint],q['joints'][joint]) for p,q in zip(a,b)]
        return dict(peakMM=max(ds),peakTick=ds.index(max(ds)),finalMM=ds[-1])
    def direction(row):
        return [v-u for u,v in zip(row['joints']['Pelvis'],row['joints']['Head'])]
    def angle(p,q):
        d=sum(u*v for u,v in zip(p,q))/(hypot(*p)*hypot(*q))
        return degrees(acos(max(-1,min(1,d))))
    angles=[angle(direction(p),direction(q)) for p,q in zip(a,b)]
    records=[i for i,v in enumerate(angles) if v>.001]
    on=[i for i,f in enumerate(a) if sum(c['impulse'] for c in f['contacts'])>1.e-7]
    require(on and records,'没有可测受力或上身反应')
    joints={key:shift(key) for key in a[0]['joints']}
    lower=max(v['peakMM'] for k,v in joints.items() if k=='Pelvis' or k.endswith(('Thigh','Shin','Foot','Toes')))
    return dict(before=x['source'],after=y['source'],frames=len(a),
                sameBox=all(p['box']==q['box'] for p,q in zip(a,b)),
                sameContacts=all(p['contacts']==q['contacts'] for p,q in zip(a,b)),
                supportStart=on[0],supportEnd=on[-1],responseStart=records[0],responseEnd=records[-1],
                peakDegrees=max(angles),peakTick=angles.index(max(angles)),
                maxLowerMM=lower,joints=joints)


def match(take,audit):
    stem=take.name.removesuffix('.take.json')
    hits=retrieve(take.parent,stem+'.hits')
    summary=retrieve(audit,'summary')
    sender=retrieve(take.parent,'report')['cases'][stem]
    require(sender['final']['source']==summary['source'] and sender['proof']==summary['proof'],'正式试拍摘要不符')
    rows=retrieve(audit,'rows')
    expected=[dict(time=r['timeFrame'],tick=r['tick'],hits=r['impulse']) for r in rows if r['impulse']]
    require(expected==hits,'实际受力子步与提交的日志不同')
    return len(hits)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ['before','beforeAudit','after','afterAudit']:
        parser.add_argument(arg,type=Path)
    parser.add_argument('--trace',action='store_true',help='Check the submitted substep log and publication hashes')
    args=parser.parse_args()
    record=compare(read(args.before,args.beforeAudit),read(args.after,args.afterAudit))
    if args.trace:
        record['matchedSteps']=match(args.after,args.afterAudit)
    print(json.dumps(record,allow_nan=False))
