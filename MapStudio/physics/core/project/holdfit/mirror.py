"""Rescan physically reflected, translated and reordered world geometry."""
from audit import (Path,sys,load,save,build,run,read_frame,Buffer,translated,hashlib,zstd,
                   subprocess,struct,np,io,DOTNET,gap,need,json)

def encode(meshes,remap,tick):
    v=io.BytesIO()
    integer=lambda n:v.write(struct.pack('<i',n))
    integer(tick)
    for i in remap:
        values=(meshes[i].tri*[-1,1,1]+[1.5,.375,-2]).astype('<f4')
        integer(1)
        title=f'mirrored {i}'.encode('ascii')
        integer(len(title))
        v.write(title)
        integer(len(values))
        v.write(values.tobytes())
    return v.getvalue()

def rescan(out,job,k):
    root=out.parents[1]
    evidence=load(root/'releaseaudit/review-GEXRmn'/(k+'.retreat.evidence.json'))
    source=root/evidence['source']
    need(source.resolve().is_relative_to(root/'retreat'),'capture')
    base=load(job/(k+'.scan.json'))
    mirrored=load(out/(k+'.mirror.json'))
    need(evidence['copy']==mirrored['source']==base['copy'],'wrong source')
    remap=mirrored['remap']
    primary=remap[evidence['rolePairs']['giver'][0]]
    n=evidence['duration']
    old,new=hashlib.sha256(),hashlib.sha256()
    reports=[]
    with zstd.open(source,'rb') as stream,subprocess.Popen(
        [DOTNET/'dotnet.exe',out/'check.dll',str(n)],cwd=out,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        try:
            for t in range(n):
                meshes,geometry=read_frame(stream,t,old)
                need(evidence['rows'][t]['geometry']==geometry,'geometry')
                raw=bytearray(encode(meshes,remap,t))
                item=mirrored['rows'][t]
                position=np.array(item['position'],dtype='<f4')
                offset=(position+np.array(item['delta'],dtype='<f4'))-position
                translated(raw,offset*[-1,1,1])
                actual,sha=read_frame(io.BytesIO(raw),t,new)
                proc.stdin.write(struct.pack('<i',len(raw)))
                proc.stdin.write(raw)
                proc.stdin.flush()
                count=flags=0
                if t:
                    r=json.loads(proc.stdout.readline())
                    need(r['tick']==t-1,'sweep')
                    count=r['checks']
                    flags=len(r['rows'])
                hits=gap(actual[primary],actual[4])
                before=base['rows'][t]['skinAfter']
                after=hits.get('mm')
                need((before is None)==(after is None),'unmatched distance')
                mismatch=abs(after-before) if before is not None else 0
                need(mismatch<.001,'asymmetry')
                reports.append(dict(tick=t,geometry=sha,skinMm=after,errorMm=mismatch,
                     checksFromPrevious=count,flagsFromPrevious=flags))
            proc.stdin.close()
            need(proc.wait()==0,'sweep')
        except BaseException:
            proc.kill()
            raise
    need(old.hexdigest()==evidence['vertices'],'vertices')
    summary=dict(synthetic=True,copy=base['copy'],original=old.hexdigest(),vertices=new.hexdigest(),
        maxErrorMm=max(r['errorMm']for r in reports),checks=sum(r['checksFromPrevious']for r in reports),
        flags=sum(r['flagsFromPrevious']for r in reports),rows=reports)
    save(out/(k+'.result.json'),summary)
    print(k,summary['maxErrorMm'],summary['checks'],summary['flags'],flush=True)

if __name__=='__main__':
    job,out=[Path(x).resolve()for x in sys.argv[1:]]
    need(out.parent==job.parent and out.parent.name=='holdfit' and out.name.startswith('mirror-'),'output')
    build(out)
    for k in '01':rescan(out,job,k)
