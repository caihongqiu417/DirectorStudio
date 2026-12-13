"""Independent signed segment-through-triangle check at each recorded witness time."""
from search import local,folder,load,write,BASE,sys,HERE
import struct,json
sys.path.insert(0,str(HERE.parents[2]/'grasp'))
from clearance import np,narrow

def read(file,count,tick):
    with file.open('rb') as f:
        stride=file.stat().st_size//count
        f.seek(stride*tick)
        get=lambda:struct.unpack('<i',f.read(4))[0]
        assert get()==tick
        meshes=[]
        for k in range(5):
            data=[]
            for _ in range(get()):
                f.seek(get(),1)
                data.append(np.frombuffer(f.read(get()*36),dtype='<f4').reshape(-1,3,3))
            meshes.append(np.vstack(data).astype('f8'))
        assert f.tell()==stride*(tick+1)
        return meshes

def validate(root,idx):
    audit=load(root/(idx+'.audit.json'))
    archive=BASE/'early'/audit['folder']/('early'+idx+'-after.bin')
    verified=[]
    for line in (root/(idx+'.jsonl')).read_text('utf8').splitlines():
        row=json.loads(line)
        if not row['rows']:continue
        tick=row['tick']
        before,after=[read(archive,audit['duration'],n) for n in [tick,tick+1]]
        for a,b in sorted(set((r['a'],r['b']) for r in row['rows'])):
            group=[r for r in row['rows'] if (r['a'],r['b'])==(a,b) and r['between']==1]
            i,j=[[r[k] for r in group] for k in ['i','j']]
            assert len(set(zip(i,j)))==len(group)
            def probe(t):
                x,y=[before[k][ix]+(after[k][ix]-before[k][ix])*t for k,ix in [(a,i),(b,j)]]
                return int(narrow(x,y)[1].sum())
            measured=probe(np.asarray([r['t'] for r in group])[:,None,None])
            assert measured==len(group)
            fractions=[probe(s/16) for s in range(17)]
            assert fractions[0]==fractions[-1]==0
            verified.append(dict(tick=tick,a=a,b=b,witnesses=measured,step=1/16,samples=fractions))
    return verified

if __name__=='__main__':
    root=local(sys.argv[1])
    data={p.stem:validate(root,p.stem) for p in root.glob('[0-9].json')}
    write(folder('witness')/'samples.json',data)
    print(data)
