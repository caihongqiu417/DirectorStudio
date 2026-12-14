"""Separate close-contact tests from the two adjacent surfaces of each limb."""
import argparse
from collections import Counter,defaultdict
import gzip
import json
import math
from pathlib import Path
from tempfile import mkdtemp


def need(v,msg):
    if not v:raise ValueError(msg)


def scope(a,b):
    need(0<=a<4 and a<b<15,'Unexpected forearm channel')
    if b<4:return 'ownOtherForearm' if a//2==b//2 else 'partnerForearm'
    if b<8:
        if b==a+4:return 'wristJoin'
        return 'ownOtherHand' if a//2==(b-4)//2 else 'partnerHand'
    if b==8:return 'prop'
    if b<11:return 'ownBody' if a//2==b-9 else 'partnerBody'
    if b==a+11:return 'elbowJoin'
    return 'ownOtherUpper' if a//2==(b-11)//2 else 'partnerUpper'


def regions(raw):
    grouped=defaultdict(dict)
    for s in raw['samples']:
        for g,parts in enumerate(s['regions']):
            if 4<=g<=8:continue
            need(sum(p['count'] for p in parts)==s['counts'][g],'Missing material coverage')
            for p in parts:
                mesh=raw['model'][p['skin']]
                name=mesh['parts'][p['part']]['name']
                tag=f"{p['skin']}:{name}"
                count=grouped[str(g)].setdefault(tag,dict(minimum=p['count'],peak=0))
                count['minimum']=min(count['minimum'],p['count'])
                count['peak']=max(count['peak'],p['count'])
    return grouped


def subset(rows,margin):
    items=defaultdict(list)
    details=[]
    for f in rows:
        seen=set()
        expected={(a,b) for a in range(4) if f['counts'][a] for b in range(a+1,15)}
        for pair in f['pairs']:
            a,b=pair['a'],pair['b']
            need((a,b) not in seen,'Duplicate pair')
            seen.add((a,b))
            kind=scope(a,b)
            if b<4 and f['counts'][b]==0:continue
            mm=pair['mm']
            if pair['exact']:need(mm is not None and math.isfinite(mm) and mm>=0,'Missing minimum')
            else:need(mm is None or mm>=margin-.001,'Incorrect clipping bound')
            need(sum(c['count'] for c in pair['contacts'])==pair['crossed'],'Incomplete contact counts')
            if pair['crossed']:need(mm==0.,'Distance mismatch')
            items[kind].append((f['tick'],pair))
            if pair['crossed'] or pair['unresolved']:
                details.append(dict(tick=f['tick'],kind=kind,**pair))
        need(seen==expected,'Missing channel')
    results={}
    for kind,entries in items.items():
        nearest=[(p['mm'],t,p) for t,p in entries if p['exact']]
        closest=None
        if nearest:
            mm,t,hit=min(nearest,key=lambda e:e[0])
            closest=dict(tick=t,mm=mm,a=hit['a'],b=hit['b'],left=hit['left'],right=hit['right'])
        totals=Counter()
        for tick,p in entries:totals[tick]+=p['crossed']
        peaks=max(totals.values())
        results[kind]=dict(comparisons=len(entries),peak=peaks,
             peakAt=[t for t,value in totals.items() if value==peaks and value>0],
             frames=[t for t,value in totals.items() if value>0],crossed=sum(totals.values()),
             unresolved=sum(p['unresolved'] for _,p in entries),closest=closest,
             lowerBoundMm=None if closest else margin-.001)
    return results,details


def summarize(raw):
    samples=raw['samples']
    header=raw['caps']
    expected=list(range(header['first'],header['last']+1))
    need([r['tick'] for r in samples]==expected,'Missing frame')
    need(max(raw['jointMM'],raw['jointDeg'],raw['markMM'])<=.001,'Unbound capture')
    margin=raw['margin']*1000
    check,issues=subset(samples,margin)
    sub=[f for f in samples if 19<=f['tick']<=31]
    result={k:raw[k] for k in ['caps','receipt','actors','skipped','jointMM','jointDeg','markMM']}
    result.update(groups=regions(raw),checks=check,partial=subset(sub,margin)[0],
         missing={i:[s['tick'] for s in samples if not s['counts'][i]] for i in range(4)},
         marks=sum(f['marks'] for f in samples))
    return result,issues


def compare(a,b):
    need(a['actors']==b['actors'] and a['model']==b['model'],'Different actor or renderer sets')
    result=[]
    for old,new in zip(a['samples'],b['samples'],strict=True):
        need(old['tick']==new['tick'] and old['counts'][:9]==new['counts'][:9],'Unmatched hand or arm groups')
        for p,q in zip(old['pairs'],new['pairs'],strict=True):
            need((p['a'],p['b'])==(q['a'],q['b']),'Unmatched channels')
            def hits(probe):
                return Counter({(c['left'],c['right']):c['count'] for c in probe['contacts']})
            change=hits(q)-hits(p)
            if change:
                result.append(dict(tick=new['tick'],a=q['a'],b=q['b'],kind=scope(q['a'],q['b']),
                    previous=p['crossed'],current=q['crossed'],added=[dict(left=i,right=j,count=n) for (i,j),n in change.items()]))
    return result


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dir',type=Path)
    args=parser.parse_args()
    files=sorted(args.dir.glob('*-previous.json.gz'))
    need(files,'No measurement')
    out=Path(mkdtemp(prefix='review-',dir=args.dir))
    print(out)
    for before in files:
        key=before.name.split('-')[0]
        pair={}
        for case in ('previous','trial'):
            raw=json.loads(gzip.decompress((args.dir/(key+'-'+case+'.json.gz')).read_bytes()))
            pair[case]=raw
            info,issues=summarize(raw)
            with (out/(key+'-'+case+'.json')).open('x',encoding='utf8') as f:
                json.dump(info,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))
            with gzip.open(out/(key+'-'+case+'.issues.json.gz'),'xt',encoding='utf8') as f:
                json.dump(issues,f,ensure_ascii=False,allow_nan=False,separators=(',',':'))
            print(key,case,{n:(x['crossed'],x['unresolved'],round(x['closest']['mm'],3) if x['closest'] else None)
                            for n,x in info['checks'].items()})
        change=compare(pair['previous'],pair['trial'])
        with (out/(key+'-change.json')).open('x',encoding='utf8') as f:json.dump(change,f,ensure_ascii=False)
        print('Increases',Counter(v['kind'] for v in change))
