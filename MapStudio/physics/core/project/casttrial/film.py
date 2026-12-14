"""One fixed camera pair, including trials where the grip moves the prop."""
from pathlib import Path
import sys,copy,tempfile,subprocess,gzip,struct
from contextlib import ExitStack
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent))
from swivel.checkpose import film,compare,read,save,layout,sha,sample,need
from scan import Frame,DOTNET,distance,vec

def measure(source,trial):
    stamp,doc,before,_=source
    _,edited,after,_=trial
    left,right=copy.deepcopy(doc),copy.deepcopy(edited)
    a,b=left['handoffs'][0],right['handoffs'][0]
    template={'mode':'axis'}
    if b.get('holdTrack'):
        need(not a.pop('holdTrack',''),'Unexpected source track')
        result=compare.compare((stamp,left,*source[2:]),trial)
        need(not result['ownerChanged'] and not result['propChanged'],'Expected fixed prop')
        template=dict(mode='free',details=result)
    else:
        for field in ['giverGripNormal','receiverGripNormal']:
            need(not any(a[field].values()) and any(b[field].values()),'Existing grip face')
            a[field]=b[field]
        need(left==right,'Non grip edit')
    shift=[]
    for i,(s,t) in enumerate(zip(before,after,strict=True)):
        old,new=s['row'],t['row']
        need(all(old[k]==new[k] for k in ['owner','rotation','scale','tick']),'Prop identity or orientation')
        shift.append(distance(vec(old['position']),vec(new['position'])))
    return dict(**template,offsetMm=shift,peakMm=max(shift),peakTick=shift.index(max(shift)))

def record(before,reports,after,updated,k,out,env):
    clips=[sample(folder,k) for folder in (before,after)]
    result=measure(*clips)
    print(k,result['mode'],result['peakMm'],result['peakTick'],flush=True)
    save(out/(k+'.compare.json'),result)
    metrics=[read(p/(k+'.json')) for p in (reports,updated)]
    info,doc,states,_=clips[0]
    for (header,project,poses,_),report in zip(clips,metrics):
        need(header==report['receipt'] and len(poses)==len(report['rows']),'Changed data')
        need(layout(project)[1:]==layout(doc)[1:] and project['fps']==doc['fps'] and
             len(poses)==len(states) and project['props']==doc['props'],'Mismatched scene')
        for t,(s,r) in enumerate(zip(poses,report['rows'],strict=True)):
            need(s['row']['owner']==r['owner'] and s['row']['tick']==r['tick']==t,'Invalid report order')
    links,wide,axis,scale=film.setup(clips)
    names=[k+'-front',k+'-reverse']
    with ExitStack() as stack:
        inputs=[stack.enter_context(gzip.open(p/(k+'.mesh.gz'),'rb')) for p in (before,after)]
        proc=stack.enter_context(subprocess.Popen([DOTNET/'dotnet.exe',out/'View.dll'],stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,cwd=out,env=env))
        writers=[stack.enter_context(film.encode(out/(name+'.mp4'),doc['fps'])) for name in names]
        for t,s in enumerate(states):
            frames=[Frame(file,t) for file in inputs]
            need(all(f.sha==clips[i][2][t]['geometry'] for i,f in enumerate(frames)),'Geometry binding')
            if t==0:travel,zoom=film.close_camera(frames[0],states)
            views=[film.raster(proc,t,f,links[i][t][0],wide,travel[t],axis,scale,zoom) for i,f in enumerate(frames)]
            for i,name in enumerate(names):
                pic=film.panel(doc,t,clips,views,metrics,i,False)
                if t==doc['handoffs'][0]['frame']:pic.save(out/(name+f'-{t}.png'))
                writers[i].stdin.write(pic.tobytes())
        need(all(not f.read(1) for f in inputs),'Trailing frame')
        proc.stdin.write(struct.pack('<i',-1))
        proc.stdin.close()
        need(proc.wait()==0,'Renderer failed')
        for writer in writers:
            writer.stdin.close()
            need(writer.wait()==0,'Encoding failed')
    return dict(label=k,original=info,candidate=clips[1][0],sameInput=False,
        views={name:sha(out/(name+'.mp4')) for name in names},comparison=sha(out/(k+'.compare.json')))

if __name__=='__main__':
    source,old,host,new,target=[Path(s).resolve(strict=True) for s in sys.argv[1:]]
    out=Path(tempfile.mkdtemp(prefix='film-',dir=target))
    print(out,flush=True)
    env=film.compile_view(out)
    records=[record(source,old,host,new,str(i),out,env) for i in range(len(read(host/'receipt.json')))]
    save(out/'film.json',records)
    subprocess.run(['node',here.parent/'exchangecheck/check.mjs',out],check=True)
