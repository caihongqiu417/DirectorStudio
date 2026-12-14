"""Recount every sweep witness from the same measured mesh and solver rows."""
import sys,tempfile,json,struct,subprocess
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'drape'))
from audit import DOTNET,PROJECT,faces,need,sha,read,save,tool

CLIPS=['study-QEs98q','study-pK1w12']
VERSIONS=['original','moved','skin']

def compile_cs(out,name,files,env):
    sdk=max((p for p in (DOTNET/'sdk').glob('10.*')if '-'not in p.name),
            key=lambda p:tuple(map(int,p.name.split('.'))))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig',
        '-nostdlib+','-optimize+','-parallel-','-main:'+name,'-out:'+name+'.dll','@refs.rsp',*files],
        cwd=out,env=env,check=True)
    save(out/(name+'.runtimeconfig.json'),read(out/'measure.runtimeconfig.json'))

def source(root,index):
    study=root/'drape'/CLIPS[index]
    report=read(study/'report.json')
    folder=(study.parent/report['folder']).resolve(strict=True)
    project=(root/report['file']).resolve(strict=True)
    need(folder.parent==study.parent and project.is_relative_to(root),'capture location')
    need(sha(project)==report['input'],'source changed')
    take=read(project)
    meta=read(folder/'actor.json')
    need(sha(folder/'actor.bin')==report['binary']==meta['binary'] and meta['source']==report['input'],'actor')
    need(meta['frames']==len(take['frames'])==124 and meta['fps']==take['fps']==24,'timing')
    actor=np.fromfile(folder/'actor.bin','<f4').reshape(124,len(meta['joints']),3)
    audit,=[p for p in study.glob('audit-*')if (p/'report.json').exists()]
    checks=read(audit/'report.json')
    versions=[]
    for key in VERSIONS:
        item=report['versions'][key]
        file=study/(key+'.json')
        result=audit/file.name
        data=read(file)
        review=read(result)
        need(sha(file)==item['proof']==review['proof'] and sha(result)==checks[key]['audit'],'changed cloth or audit')
        need(data['token']==item['token']==review['token'] and review['input']==data['file']==report['input']
             and review['binary']==report['binary'],'audit identity')
        need(review['intervals']==123 and len(data['rows'])==len(review['rows'])==124 and
             all(i==a['tick']==b['tick']for i,(a,b)in enumerate(zip(data['rows'],review['rows']))),'order')
        cloth=np.array([s['vertices']for s in data['rows']])
        versions.append((key,data,review,cloth))
    return report,take,meta,actor,versions,audit

def sweep(out,env,actor,groups,data,cloth):
    sheet=faces(np.array(data['triangles']),[data['item']]*len(data['triangles']))
    def stream(x,parts):
        return struct.pack('<i',len(parts))+b''.join(label+x[tri].astype('<f4').tobytes()for label,tri in parts)
    buf=bytearray()
    for t in range(len(actor)):
        frame=struct.pack('<i',t)+stream(actor[t],groups)+stream(cloth[t],sheet)
        buf.extend(struct.pack('<i',len(frame)))
        buf.extend(frame)
    proc=subprocess.run([DOTNET/'dotnet.exe',out/'Probe.dll',str(len(actor))],input=buf,cwd=out,env=env,
                        stdout=subprocess.PIPE,check=True)
    return [json.loads(line)for line in proc.stdout.splitlines()]

def recount(rows,review):
    n=len(review['rows'])
    need(len(rows)==n-1,'intervals')
    entries=[dict(tick=t,cross=0,unsure=0,between=0,pending=0)for t in range(n)]
    for t,interval in enumerate(rows,1):
        prior=review['rows'][t]
        hits=interval['rows']
        need(t==interval['tick']and prior['flags']==len(hits) and prior['checks']==interval['checks'] and
             prior['example']==(hits[0]if hits else None),'sweep mismatch')
        for h in hits:
            for key,idx,yes,no in [('start',t-1,'cross','unsure'),('between',t,'between','pending'),('end',t,'cross','unsure')]:
                if h[key]:
                    r=entries[idx]
                    tag=yes if h[key]==1 else no
                    r[tag]+=1
                    if tag+'Example'not in r:r[tag+'Example']=h
    return entries

def summarize(key,data,cloth,review,rep,rows):
    # Offset from the rail's vertical plane, not the prior solver's relative-to-original peak.
    up=np.array([0.,1.,0.])
    support=rep['request']['support']
    normal=np.cross(up,np.subtract(support['to'],support['from']))
    normal/=np.linalg.norm(normal)
    shift=1000*np.max(np.abs((cloth-cloth[0])@normal),axis=1)
    over=np.flatnonzero(shift>10.)
    settled=int(over[-1])+1 if len(over)and over[-1]<len(rows)-1 else None
    item=rep['versions'][key]
    for r,sim,scan,s in zip(rows,data['rows'],review['rows'],shift,strict=True):
        r.update(mm=scan['mm'],part=scan['part'],hits=sim['hits'],swingMm=float(s))
    hits=[r['tick']for r in rows if r['hits']]
    need(hits==item['hits'],'simulation hit list')
    first=lambda tag:next((r['tick']for r in rows if r[tag]),None)
    return dict(key=key,proof=item['proof'],token=item['token'],delta=item['delta'],hits=hits,
        firstProxy=first('hits'),firstMesh=first('cross'),firstIntervalEnd=first('between'),
        nearest=review['closest'],peakMm=float(shift.max()),peakFrame=int(shift.argmax())if len(over)else None,
        settled=settled,flags=review['flags'],unresolved=sum(r['pending']+r['unsure']for r in rows),rows=rows)

def prepare(root):
    out=Path(tempfile.mkdtemp(dir=root/'drapeview',prefix='view-'))
    print(out,flush=True)
    env=tool(out)
    compile_cs(out,'Probe',[PROJECT/'sweep/Linear.cs',HERE/'Probe.cs'],env)
    for index in range(len(CLIPS)):
        report,take,meta,actor,versions,audit=source(root,index)
        material=[meta['names'][meta['joints'][i]]for i,j,k in meta['triangles']]
        groups=faces(np.array(meta['triangles']),material)
        info=dict(index=index,study=CLIPS[index],project=report['file'],source=report['input'],
                  actor=report['binary'],audit=audit.name,frames=124,fps=24,versions=[])
        for key,data,review,cloth in versions:
            rec=sweep(out,env,actor,groups,data,cloth)
            rows=recount(rec,review)
            summary=summarize(key,data,cloth,review,report,rows)
            summary['audit']=sha(audit/(key+'.json'))
            info['versions'].append(summary)
            print(index,key,[summary[tag]for tag in ['firstProxy','firstMesh','peakFrame','settled','unresolved']],flush=True)
        save(out/(str(index)+'.events.json'),info)
    return out

if __name__=='__main__':prepare(Path(sys.argv[1]).resolve())
