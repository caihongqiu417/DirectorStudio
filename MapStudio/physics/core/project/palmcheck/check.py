"""Fold independently measured material pairs back to ten channel pairs per frame."""
import argparse
from collections import defaultdict
import gzip
import hashlib
from itertools import combinations
import json
import math
from pathlib import Path
from tempfile import mkdtemp


def require(ok,msg):
    if not ok:raise ValueError(msg)


def reference_counts(rows,key):
    hit=rows.get(key,{})
    return hit.get('cross',0),hit.get('uncertain',0)


def check(blob,ref):
    meta=blob['receipt']
    require(meta==ref['receipt'],'Mismatched capture')
    parts=blob['parts']
    roles=blob['hands']
    require([(h['actor'],h['hand']) for h in roles]==[tuple(k) for k in ref['summary']['handOrder']],
            'Changed hand order')
    by_group=defaultdict(list)
    for i,p in enumerate(parts):
        g=p['group']
        require(0<=g<=4 and p['count']>0,'Invalid group or material count')
        if g<4:require(sum(p['digitFaces'])==p['count'],'Invalid digit coverage')
        by_group[g].append(i)
    require(len(by_group)==5,'Missing channel')
    material_pairs={(i,j) for i,j in combinations(range(len(parts)),2) if parts[i]['group']!=parts[j]['group']}
    channel_pairs={f'{i}-{j}' for i,j in combinations(range(5),2)}
    buckets=defaultdict(list)
    rollup=defaultdict(list)
    max_error=0.
    expected=list(range(blob['start'],blob['end']+1))
    require([f['tick'] for f in blob['samples']]==expected,'Missing frame')
    for f in blob['samples']:
        t=f['tick']
        frame=ref['rows'][t]
        require(frame['tick']==t,'Reference frame mismatch')
        seen=set()
        groups=defaultdict(list)
        for r in f['rows']:
            key=r['a'],r['b']
            require(key in material_pairs and key not in seen,'Unexpected material pair')
            seen.add(key)
            require(math.isfinite(r['mm']) and r['mm']>=0,'Invalid minimum')
            a,b=parts[key[0]]['group'],parts[key[1]]['group']
            require(0<=r['i']<sum(parts[i]['count'] for i in by_group[a]) and
                    0<=r['j']<sum(parts[i]['count'] for i in by_group[b]),'Invalid triangle ID')
            require(all(isinstance(r[k],int) and r[k]>=0 for k in ['strict','between','unknown','unsure']),'Invalid count')
            require(not r['strict'] or r['mm']==0.,'Positive crossing distance')
            require(not r['between'] or (t>blob['start'] and 0<r['sample']<1 and len(r['witness'])==2),
                    'Interval without a witness')
            groups[f'{a}-{b}'].append(r)
            # The four hand materials are measured separately against all prop parts.
            bucket=(key[0],key[1] if b<4 else -1)
            buckets[bucket].append((t,r))
        require(material_pairs==seen and set(groups)==channel_pairs,'Coverage gap')
        for key,items in groups.items():
            nearest=min(r['mm'] for r in items)
            error=abs(nearest-frame['distances'][key])
            max_error=max(error,max_error)
            require(error<1.e-7,('Distance mismatch',t,key,error))
            counts={k:sum(r[k] for r in items) for k in ('strict','unknown','between','unsure')}
            require((counts['strict'],counts['unknown'])==reference_counts(frame['hits'],key),
                    ('Frame count mismatch',t,key))
            if t>blob['start']:
                require((counts['between'],counts['unsure'])==reference_counts(ref['swept'][t-1],key),
                        ('Sweep count mismatch',t,key))
            rollup[key].append(dict(tick=t,mm=nearest,**counts))
    def aggregate(samples):
        row=min(samples,key=lambda r:r['mm'])
        return dict(closestTick=row['tick'],closestMm=row['mm'],
                    cueMm=next((r['mm'] for r in samples if r['tick']==meta['frame']),None),
                    **{key:sum(r[key] for r in samples) for key in ['strict','unknown','between','unsure']})
    split=[]
    for (a,b),items in buckets.items():
        stats=aggregate([dict(tick=t,**r) for t,r in items])
        def desc(i):
            if i<0:return {'group':4,'name':'*'}
            return {k:parts[i][k] for k in ['group','name']}
        split.append(dict(left=desc(a),right=desc(b),**stats,
                   frames=sorted({t for t,r in items if r['strict']}),
                   intervals=sorted({t-1 for t,r in items if r['between']})))
    return dict(source=meta['copy'],fps=meta['fps'],frame=meta['frame'],start=expected[0],end=expected[-1],
        hands=roles,triangles=[sum(parts[i]['count'] for i in by_group[g]) for g in range(5)],
        materials=parts,materialPairs=len(material_pairs),frameChecks=len(material_pairs)*len(expected),
        intervalChecks=len(material_pairs)*(len(expected)-1),maxDistanceErrorMm=max_error,
        channels={k:aggregate(v) for k,v in rollup.items()},split=split)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for field in ('scan','original','adjusted'):parser.add_argument(field,type=Path)
    args=parser.parse_args()
    summary={}
    for path in sorted(args.scan.glob('*.json.gz')):
        k,kind=path.name.removesuffix('.json.gz').split('-')
        require(k.isdigit() and kind in ('original','adjusted'),'Unexpected filename')
        raw=path.read_bytes()
        document=json.loads(gzip.decompress(raw))
        comparison=(getattr(args,kind)/(k+'.json')).read_bytes()
        value=check(document,json.loads(comparison))
        value.update(scanDigest=hashlib.sha256(raw).hexdigest(),referenceDigest=hashlib.sha256(comparison).hexdigest())
        summary[path.name]=value
        print(path.name,value['frameChecks'],value['intervalChecks'],value['maxDistanceErrorMm'],
              {k:sum(g[k] for g in value['channels'].values()) for k in ['strict','unknown','between','unsure']})
    require(summary and all(name.replace('original','adjusted') in summary and
            name.replace('adjusted','original') in summary for name in summary),'Unpaired results')
    out=Path(mkdtemp(prefix='checked-',dir=args.scan))
    with (out/'summary.json').open('x',encoding='utf8') as f:
        json.dump(summary,f,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    print(out)
