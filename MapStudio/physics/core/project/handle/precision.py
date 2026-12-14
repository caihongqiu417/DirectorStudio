"""Compare cold-load mesh bytes and each triangle vertex with the paired capture."""
from verify import *
import struct

def int32(f):return struct.unpack('<i',f.read(4))[0]
def compare(a,b):
    n=int32(a)
    assert int32(b)==n
    worst=0
    count=0
    for _ in range(n):
        assert a.read(int32(a))==b.read(int32(b))
        m=int32(a)
        assert int32(b)==m
        x=np.frombuffer(a.read(m*36),'<f4').reshape(-1,3)
        y=np.frombuffer(b.read(m*36),'<f4').reshape(-1,3)
        if m:worst=max(worst,float(np.linalg.norm(x-y,axis=1).max())*1000)
        count+=len(x)
    return dict(maximumMm=worst,vertices=count)
def precision(mesh,k):
    base=ROOT/'combined/before-t3g6pvkq'
    old=state_rows(base,k)
    new=state_rows(mesh,k)
    actual=read(mesh/'run.json')['sources'][k]
    assert digest(mesh/(k+'.directorpack'))==actual['copy']
    assert digest(mesh/(k+'.states.json'))==actual['states']
    with open_stream(mesh/(k+'.bin')) as f:assert hashlib.file_digest(f,'sha256').hexdigest()==actual['vertices']
    free=doc(mesh/(k+'.directorpack'))['handoffs'][0]['carryEnd']
    omit=lambda item:{key:v for key,v in item.items() if key!='geometry'}
    rows=[]
    with (base/(k+'.bin')).open('rb') as a,open_stream(mesh/(k+'.bin')) as b:
        for t in range(len(old)):
            assert int32(a)==int32(b)==t
            pair=[compare(a,b) for j in range(5)]
            if t>=free:
                assert omit(old[t])==omit(new[t])
                assert pair[-1]['maximumMm']==0
                rows.append(dict(tick=t,identical=old[t]==new[t],groups=pair))
    result=dict(mesh=mesh.name,copy=actual['copy'],rows=rows,
       maxHandMm=max(group['maximumMm'] for r in rows for group in r['groups'][:4]))
    print(mesh.name,result['maxHandMm'],sum(r['identical'] for r in rows))
    write(fresh('precision')/(k+'.json'),result)
if __name__=='__main__':precision(local(sys.argv[1]),sys.argv[2])
