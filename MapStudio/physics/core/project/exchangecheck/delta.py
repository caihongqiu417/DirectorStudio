"""Compare all corresponding captured vertices, retaining the unchanged subset."""
import argparse
from contextlib import ExitStack
import gzip
from pathlib import Path
import tempfile
from scan import sample,Frame,need,np,save,sha
from compare import compare


def maximum(a,b):
    need(a.groups==b.groups,'Mesh topology or material changed')
    result=[]
    for start,end,parts in a.groups:
        value=0.
        if memoryview(a.raw)[start:end]!=memoryview(b.raw)[start:end]:
            for _,n,offset in parts:
                if not n:continue
                def positions(r):
                    return np.frombuffer(r.raw,dtype='<f4',count=n*9,offset=offset).reshape(-1,3).astype(float)
                d=positions(a)-positions(b)
                peak=float(np.sqrt(np.einsum('ij,ij->i',d,d).max())*1000.)
                need(np.isfinite(peak),'Invalid mesh coordinate')
                value=max(value,peak)
        result.append(value)
    return result


def delta(previous,trial,k,original,candidate,paired):
    need(paired['original']==original[0] and paired['candidate']==candidate[0],'Mismatched pose comparison')
    rows=[]
    with ExitStack() as stack:
        left,right=[stack.enter_context(gzip.open(path/(k+'.mesh.gz'),'rb')) for path in (previous,trial)]
        for t,(raw,sa,sb) in enumerate(zip(paired['rows'],original[2],candidate[2],strict=True)):
            a,b=Frame(left,t),Frame(right,t)
            need(raw['tick']==t and a.sha==sa['geometry'] and b.sha==sb['geometry'],'Unbound triangle stream')
            steps=maximum(a,b)
            inactive=[None if i in raw['active'] else mm for i,mm in enumerate(steps)]
            rows.append(dict(tick=t,active=raw['active'],maximumMm=steps,inactiveMm=inactive))
        need(not left.read(1) and not right.read(1),'Trailing data')
    byGroup=[max(r['inactiveMm'][i] for r in rows if r['inactiveMm'][i] is not None) for i in range(5)]
    quiet=max(max(r['inactiveMm']) for r in rows if not r['active'])
    return dict(original=original[0]['copy'],candidate=candidate[0]['copy'],
        originalMesh=original[0]['files']['mesh.gz'],candidateMesh=candidate[0]['files']['mesh.gz'],
        maxInactiveMm=max(byGroup),maxQuietMm=quiet,maxPropMm=byGroup[-1],
        maxHandsMm=byGroup[:4],rows=rows)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ('previous','trial','out'):parser.add_argument(key,type=Path)
    parser.add_argument('keys',nargs='*')
    args=parser.parse_args()
    out=Path(tempfile.mkdtemp(prefix='delta-',dir=args.out))
    print(out,flush=True)
    for k in args.keys or ['0','1']:
        need(k.isascii() and k.isdigit(),'Numeric label required')
        a=sample(args.previous,k)
        b=sample(args.trial,k)
        result=delta(args.previous,args.trial,k,a,b,compare(a,b))
        save(out/(k+'.delta.json'),result)
        print(k,{s:n for s,n in result.items() if s.startswith('max')},flush=True)
