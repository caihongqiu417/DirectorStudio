"""Native local-axis, short blend around a measured upper-body action exit."""
from sample import setup,create,sample,write,load,local,BASE,os,command,sys,sha,document,shutil
from trials import archive
from dist import solve

def keyrun(private,inputs):
    out=create('keys')
    jobs=[]
    for i,src in enumerate(inputs):
        target=out/f'{i}.directorpack'
        shutil.copyfile(src,target)
        jobs.append(dict(label=str(i),file=str(target),controls=True))
    write(out/'input.json',dict(jobs=jobs))
    os.environ['DIRECTOR_CPU_READBACK']=str(out)
    player=private/'player/DirectorStudio.exe'
    command([player,'-batchmode','-nographics','-disable-gpu-skinning','-noaudio','-job-worker-count','1',
      '-logFile',out/'player.log'],player.parent,out/'stdout.log',720)
    text=(out/'player.log').read_text('utf8',errors='replace')
    assert 'READBACK_COMPLETE' in text and 'NullGfxDevice' in text
    return out

def apply(keys,inputs):
    out=create('transition')
    for index,src in enumerate(inputs):
        assert sha(src)==sha(keys/f'{index}.directorpack')
        doc=document(src)
        h,=doc['handoffs']
        actor=next(a for a in doc['actors'] if a['id']==h['giver'])
        key=load(keys/f'{index}.key.json')
        assert key['start']>h['carryEnd']
        assert not any(p['id']==key['id'] for p in actor['poses'])
        actor['poses'].append(key)
        target=out/f'{index}.directorpack'
        archive(src,doc,target)
        write(out/f'{index}.plan.json',dict(source=sha(src),copy=sha(target),actor=actor['id'],key=key))
    return out

if __name__=='__main__':
    engine=local(sys.argv[1]) if len(sys.argv)>1 else setup()
    inputs=sorted((BASE/'review09').glob('*-avoid.directorpack'))
    data=keyrun(engine,inputs)
    out=apply(data,inputs)
    stage=sample(engine,sorted(out.glob('*.directorpack')))
    solve(stage)
