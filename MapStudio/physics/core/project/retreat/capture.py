"""One complete mesh at a time. Retain exact Zstandard bytes and per-frame hashes."""
from lab import *
from compression import zstd

def export(mesh,k):
    record=read(mesh/'run.json')['inputs'][k]
    assert record['states']==sha(mesh/(k+'.states.json'))
    path=mesh/(k+'.bin')
    expected=record['vertices']
    assert sha(path)==expected
    n=len(read(mesh/(k+'.states.json'))['states'])
    for app,args,field in [('Program',[path,str(n)],'sweep'),('Distance',[mesh/k],'distance')]:
        output=subprocess.check_output(['dotnet',TOOLS/(app+'.dll'),*args],cwd=mesh,
            creationflags=subprocess.CREATE_NO_WINDOW|subprocess.BELOW_NORMAL_PRIORITY_CLASS)
        records=list(map(json.loads,output.splitlines()))
        assert len(records)==(n-1 if field=='sweep' else n)
        write(mesh/(k+'.'+field+'.json'),records)
        if field=='sweep':print(k,'flags',[(x['tick'],len(x['rows'])) for x in records if x['rows']],flush=True)
    dest=mesh/(k+'.bin.zst')
    with path.open('rb') as f,zstd.open(dest,'xb',level=7) as stream:shutil.copyfileobj(f,stream,1024*1024)
    with zstd.open(dest,'rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=expected:raise ValueError('Invalid archive')
    if mesh.parent!=AREA or path.is_symlink() or path.resolve().parent!=mesh or sha(path)!=expected:
        raise ValueError('Unexpected temporary capture')
    path.unlink()
    print(k,'stored',dest.stat().st_size,flush=True)

def inspect_pair(machine,copy):
    out=fresh('pair')
    info={}
    for k in REFERENCE:
        d=document(copy/(k+'.directorpack'))
        cue,=d['handoffs']
        trial=dict(actor=cue['giver'],side=cue['giverHand'],tag='review',ticks=list(range(d['duration'])))
        mesh=run(machine,{k:[trial]},'mesh',copy)
        export(mesh,k)
        info[k]=mesh.name
    write(out/'report.json',dict(copy=copy.name,meshes=info))
if __name__=='__main__':inspect_pair(local(sys.argv[1]),local(sys.argv[2]))
