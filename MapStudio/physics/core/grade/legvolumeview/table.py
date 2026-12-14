"""Tabulate the complete pressure and volume records, with no replay or output writes."""
from audit import read,archive,need,sha,sys,Path,PARTS


def metrics(review,folder):
    s=read(folder/'summary.json')
    baseline=read(review/'summary.json')
    limit=read(review/'sustain.json')['windows']['cutoffNs']
    need(s['source']==baseline['source'] and s['proof']==baseline['proof']
         and s['rows']==sha(folder/'rows.json.gz'),'审查对象或逐步记录不同')
    rows=archive(folder/'rows.json.gz')
    surface=archive(review/'rows.json.gz')
    need(len(rows)==len(surface)==s['count']and all(q['t']==r['timeFrame']and
        abs(q['ns']-sum(r['impulse'].values()))<1.e-6 for r,q in zip(surface,rows)),'受力记录和占积时序不符')
    active=max(q['t']for q in rows if q['ns']>=limit)
    # Check gaps at the start AND end of each substep. A zero solid
    # overlap could mean touching, so use the surface distances here.
    missed=sum(f for prev,r in zip(surface,surface[1:])for k,f in r['impulse'].items()
               if min(prev['bones'][k],r['bones'][k])>0)
    legMissed=sum(f for prev,r in zip(surface,surface[1:])for k,f in r['impulse'].items()
                  if k in PARTS and min(prev['bones'][k],r['bones'][k])>0)
    need(abs(missed-sum(z['impulse']for z in baseline['impulses']['directSeparations']))<1e-5,
         '分离时刻的冲量不一致')
    top=s['windows'][0]
    cols=[s['run'],top['cc'],top['sumCCSeconds'],top['steps'],sum(q['cc']>20 for q in rows),
          *[sum(q[k]for q in rows)/s['hz']for k in ('leftCC','rightCC')],active,missed,legMissed]
    print(' | '.join(str(round(v,4))if isinstance(v,float)else str(v)for v in cols))


if __name__=='__main__':
    paths=list(map(Path,sys.argv[1:]))
    need(len(paths)>0 and len(paths)%2==0,'需要每组整面审核和占积目录')
    print('工程 | 峰值 | 累计 | 入箱时刻 | 超20 | 左腿累计 | 右腿累计 | 末次受力 | 两端离箱冲量 | 其中四腿段')
    for a,b in zip(paths[::2],paths[1::2]):metrics(a,b)
