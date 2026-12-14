"""Fit only a free wrist. Fully report any contact outside the fitted interval."""
from pathlib import Path
import sys,tempfile,gzip
HERE=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(HERE/'exchangecheck'))
from scan import sample,Frame,save,read,need,sha,layout,np
sys.path.insert(0,str(HERE/'exchangefit'))
from solve import arm,axes,build,free_fit

def propose(host,report,k,out,env):
    receipt,doc,states,world=sample(host,k)
    info=read(report/(k+'.json'))
    need(info['receipt']==receipt,'Mismatched report')
    cue,_,roles=layout(doc)
    n,cut=doc['duration'],cue['frame']
    slots=[roles[role] for role in ('giver','receiver')]
    rows=[s['row'] for s in states]
    first=cue['carryStart']
    end=cue['carryEnd'] if cue['carryEnd']>=0 else n
    need(first<cut<end and not info['rows'][cut]['hits'],'Check the authored exchange pose first')
    need(all(rows[t]['reachable'] and rows[t]['owner']==cue['giver' if t<cut else 'receiver']
             for t in range(first,end)),'Unreachable or mistimed transfer')
    need(not any(row['hits'] for row in info['rows']),'Requires held surface calibration')
    basis=axes(rows,slots,cue)
    delta=np.zeros((2,n,3))
    stats=[]
    with gzip.open(host/(k+'.mesh.gz'),'rb') as raw:
        frames=[Frame(raw,t) for t in range(n)]
        need(not raw.read(1) and all(f.sha==states[t]['geometry'] for t,f in enumerate(frames)),'Edited mesh')
    for role,a,b in [(1,first,cut),(0,cut,end-1)]:
        pair=str(slots[role])+'-4'
        affected=[t for t in range(a,b) if pair in info['swept'][t]]
        if not affected:continue
        pad=max(4,round(.35*doc['fps']))
        start=max(a,affected[0]-pad)
        stop=min(b,affected[-1]+1+pad)
        limb=arm(world,cue,['giver','receiver'][role])[start:stop+1]
        data=frames[start:stop+1]
        path,metrics=free_fit(limb,data,slots,basis,role,out,env,True)
        need(not np.any(path[[0,-1]]),'Boundary moved')
        delta[role,start:stop+1]=path
        stats.append(dict(role=role,start=start,stop=stop,source=affected,**metrics))
        print(stats[-1],flush=True)
    need(stats and not np.any(delta[:,cut]),'No supported free-wrist correction')
    plan=dict(copy=receipt['copy'],frames=[dict(tick=t,giverDelta=(delta[0,t]*.001).tolist(),
                    receiverDelta=(delta[1,t]*.001).tolist()) for t in range(n)])
    target=out/(k+'.target.json')
    save(target,plan)
    save(out/(k+'.plan.json'),dict(target=sha(target),receipt=receipt,stats=stats))

if __name__=='__main__':
    source,report,target=[Path(s).resolve(strict=True) for s in sys.argv[1:4]]
    out=Path(tempfile.mkdtemp(dir=target,prefix='fit-'))
    print(out,flush=True)
    env=build(out)
    for k in sys.argv[4:]:
        need(k.isascii() and k.isdigit(),'Use unsigned numeric capture label')
        propose(source,report,k,out,env)
