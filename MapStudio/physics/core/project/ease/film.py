"""Side-by-side playback using Player triangle captures at the authored rate."""
from audit import AREA,BASE,digest,read,local,uncompress,sys,tempfile,Path
from movie import RASTER,SIZE,encode
import subprocess,struct

def render(out,audit,run,entry):
    i=entry['i']
    record=read(audit/(i+'.json'))
    assert entry['hand']==0 and entry['fps']==24 and all(record[k]==v for k,v in entry.items())
    record.update(i=int(i),labels=['已换持物角度','同角度，缓缓松指'],stills=[entry['firstFree']+2,entry['changed'][-1]])
    series=entry.get('series','handle')
    assert series in ('handle','retreat')
    if series=='retreat':record['labels']=['已调整退手','同一退手，缓缓松指']
    mesh=local(BASE/series,entry['mesh'])
    scenes={}
    anchor=out/(i+'.anchor')
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        path=Path(tmp)/(i+'.bin')
        uncompress(mesh,i,path)
        for label,src,geometry in [('before',mesh,path),('both',run,run/(i+'.bin'))]:
            if src==run:
                assert digest(geometry)==entry['geometry'] and digest(src/(i+'.states.json'))==entry['states']
            states=read(src/(i+'.states.json'))['states']
            if src==mesh:
                with anchor.open('xb') as f:
                    for state in states:
                        f.write(struct.pack('<fff',*[state['row']['hands'][entry['hand']]['palm'][k] for k in 'xyz']))
            dest=out/(i+'.'+label+'.rgb')
            subprocess.run(['dotnet',RASTER,anchor,geometry,dest,src/(i+'.digits.bin')],cwd=out,check=True)
            assert dest.stat().st_size==len(states)*4*SIZE
            scenes[label]=(states,dest)
    return record,scenes

if __name__=='__main__':
    audit=local(AREA,sys.argv[1])
    info=read(audit/'report.json')
    run=local(AREA,info['run'])
    out=Path(tempfile.mkdtemp(prefix='film-',dir=AREA))
    print(out,flush=True)
    encode(out,audit,[render(out,audit,run,r) for r in info['clips']])
