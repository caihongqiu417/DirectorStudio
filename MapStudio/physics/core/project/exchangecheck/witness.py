"""Reconstruct one strict crossing per material pair, independent of the C# predicate."""
import argparse
import gzip
import json
from pathlib import Path
import tempfile
from scan import sample,need,Frame,np,save,sha


def cut(a,b):
    # Intersect open edges of the first face with the open second triangle.
    # A point on an edge of both triangles gives no strict witness.
    for i in range(3):
        direction=a[(i+1)%3]-a[i]
        try:
            frac,u,v=np.linalg.solve(np.stack([direction,b[0]-b[1],b[0]-b[2]],axis=1),b[0]-a[i])
        except np.linalg.LinAlgError:continue
        if min(frac,1-frac,u,v,1-u-v)>0:
            return a[i]+frac*direction
    return None


def probe(before,after,hit,alpha):
    def at(frames,face):
        left=before.face(frames,face)
        right=after.face(frames,face)
        need(left['material']==right['material'],'Changing material')
        return np.array(left['vertices'])*(1-alpha)+np.array(right['vertices'])*alpha
    a=at(hit['a'],hit['i'])
    b=at(hit['b'],hit['j'])
    p=cut(a,b)
    if p is None:p=cut(b,a)
    need(p is not None,'Cannot independently reproduce a strict face crossing')
    return p.tolist()


def witness(job,k,audit):
    receipt,_,states,_=sample(job,k)
    source=audit/(k+'.pairs.json.gz')
    with gzip.open(source,'rt',encoding='utf8') as f:raw=json.load(f)
    need(raw['receipt']==receipt,'Mixed samples')
    proof=[]
    with gzip.open(job/(k+'.mesh.gz'),'rb') as stream:
        previous=None
        for t,(s,r) in enumerate(zip(states,raw['rows'],strict=True)):
            now=Frame(stream,t)
            need(now.sha==s['geometry']==r['geometry'] and r['tick']==t,'Mismatched sample')
            checked=set()
            for hit in r['flags']:
                for stage,alpha in [('start',0.),('between',hit['t']),('end',1.)]:
                    key=stage,hit['a'],hit['b'],hit['left'],hit['right']
                    if hit[stage]!=1 or key in checked:continue
                    need(stage!='between' or 0<alpha<1,'Sweep time')
                    pos=probe(previous,now,hit,alpha)
                    proof.append(dict(step=t-1,stage=stage,at=t-1+alpha,
                        channels=[hit['a'],hit['b']],faces=[hit['i'],hit['j']],
                        materials=[hit['left'],hit['right']],unityMeters=pos))
                    checked.add(key)
            previous=now
        need(not stream.read(1),'Unexpected extra samples')
    return dict(receipt=receipt,pairDigest=sha(source),proof=proof)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ('job','audit','target'):cli.add_argument(key,type=Path)
    cli.add_argument('keys',nargs='*')
    arg=cli.parse_args()
    out=Path(tempfile.mkdtemp(prefix='cross-',dir=arg.target))
    print(out,flush=True)
    for k in arg.keys or ['0','1']:
        need(k.isascii() and k.isdigit(),'Numeric sample label required')
        result=witness(arg.job,k,arg.audit)
        save(out/(k+'.json'),result)
        print(k,len(result['proof']),flush=True)
