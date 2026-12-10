import argparse,csv,json,math
from itertools import zip_longest
from pathlib import Path

p=argparse.ArgumentParser();p.add_argument('reference',type=Path);p.add_argument('--candidate',type=Path);p.add_argument('--out',type=Path,required=True);a=p.parse_args()
def value(row):return tuple(float(row[n]) for n in ('x','y','z'))
def key(row):return tuple(row[n] for n in ('work','pass','frame','actor','point'))
def group(row):return 'facing' if row['point']=='facing' else ('root' if row['point']=='root' else ('mappedBone' if row['point'] in ('Hips','LeftFoot','RightFoot') else 'visibleSkin'))
m={};counts={};first={};frames={};forward={}; fail=0
with a.reference.open(encoding='utf8') as f:
    source=csv.DictReader(f)
    if a.candidate:
        second=a.candidate.open(encoding='utf8');pairs=zip_longest(source,csv.DictReader(second))
    else:pairs=((x,x) for x in source)
    for orig,new in pairs:
        if orig is None or new is None or key(orig)!=key(new):raise ValueError('Mismatched actor, frame, or vertex key')
        work,way,frame,actor,pt=key(orig);frames.setdefault(work,set()).add(int(frame)); point=value(new)
        if not a.candidate:
            if way=='forward':forward[work,frame,actor,pt]=point;continue
            prev=forward.pop((work,frame,actor,pt))
        else:prev=value(orig)
        error=math.dist(prev,point);g=work+'/'+group(orig);m[g]=max(error,m.get(g,0.));counts[g]=counts.get(g,0)+1
        if error>1e-5:
            fail+=1
            if g not in first:first[g]={'frame':int(frame),'actor':actor,'point':pt,'gap':error}
    if a.candidate:second.close()
assert not forward
result={'comparison':'same-times-across-versions' if a.candidate else 'backwards-vs-forwards','frameCounts':{k:len(v) for k,v in frames.items()},'measurements':counts,'maxDistance':m,'violationsAboveTenMicrometers':fail,'firstMismatch':first};a.out.write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8');print('Compared',sum(counts.values()),'max',max(m.values()),'violations',fail);raise SystemExit(bool(fail))
