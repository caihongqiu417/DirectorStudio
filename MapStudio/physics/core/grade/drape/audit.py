"""Check captured meshes against a cloth surface over integer frames and linear intervals."""
import json,os,struct,sys,tempfile,subprocess,hashlib
from pathlib import Path
import numpy as np

HERE=Path(__file__).resolve().parent
PROJECT=HERE.parents[1]/'project'
sys.path.insert(0,str(PROJECT/'holdmeasure'))
from measure import need,sha,read,save,DOTNET,tool


def compile_probe(out):
    env=tool(out)
    sdk=max((p for p in (DOTNET/'sdk').glob('10.*') if '-' not in p.name),
            key=lambda p:tuple(map(int,p.name.split('.'))))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig',
        '-nostdlib+','-optimize+','-parallel-','-main:Fabric','-out:fabric.dll','@refs.rsp',
        PROJECT/'sweep/Linear.cs',PROJECT/'gripcheck/Distance.cs',
        PROJECT/'holdmeasure/AllPairs.cs',HERE/'Fabric.cs'],cwd=out,env=env,check=True)
    save(out/'fabric.runtimeconfig.json',read(out/'measure.runtimeconfig.json'))
    return env


def faces(topo,material):
    result=[]
    need(len(topo)>0 and len(topo)==len(material),'Missing faces')
    start=0
    for i in range(1,len(topo)+1):
        if i==len(topo) or material[i]!=material[start]:
            name=material[start].encode()
            result.append((struct.pack('<i',len(name))+name+struct.pack('<i',i-start),topo[start:i]))
            start=i
    return result


def measure(out,env,actor,groups,cloth,sheet):
    n=len(actor)
    need(n==len(cloth) and min(n,len(groups),len(sheet))>0,'Sample count')
    def stream(vertices,parts):
        return struct.pack('<i',len(parts))+b''.join(label+vertices[tri].astype('<f4').tobytes() for label,tri in parts)
    data=bytearray()
    for t in range(n):
        payload=struct.pack('<i',t)+stream(actor[t],groups)+stream(cloth[t],sheet)
        data.extend(struct.pack('<i',len(payload)))
        data.extend(payload)
    result=subprocess.run([DOTNET/'dotnet.exe',out/'fabric.dll',str(n)],input=data,stdout=subprocess.PIPE,cwd=out,env=env,check=True)
    rows=[json.loads(line) for line in result.stdout.splitlines()]
    need(len(rows)==n and all(r['tick']==i and r['mm']>=0 for i,r in enumerate(rows)),'Measurement order')
    return dict(rows=rows,intervals=n-1,checks=sum(r['checks'] for r in rows),
                flags=sum(r['flags'] for r in rows),closest=min(rows,key=lambda r:r['mm']))


def audit(study,mesh):
    meta=read(mesh/'actor.json')
    need(sha(mesh/'actor.bin')==meta['binary'],'Actor stream changed')
    material=[meta['names'][meta['joints'][i]] for i,j,k in meta['triangles']]
    actor=np.fromfile(mesh/'actor.bin','<f4').reshape(meta['frames'],-1,3)
    groups=faces(np.array(meta['triangles']),material)
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=study))
    print(out,flush=True)
    env=compile_probe(out)
    manifest=read(study/'report.json')
    need(manifest['input']==meta['source'] and manifest['binary']==meta['binary'],'Unbound input')
    info={}
    for name,entry in manifest['versions'].items():
        need(name.isidentifier(),'Invalid label')
        header=study/(name+'.json')
        need(sha(header)==entry['proof'],'Unbound cloth data')
        data=read(header)
        need(data['token']==entry['token'] and data['file']==meta['source'],'Stale take')
        tris=np.array(data['triangles'])
        sheet=faces(tris,[data['item']]*len(tris))
        report=measure(out,env,actor,groups,np.array([p['vertices'] for p in data['rows']]),sheet)
        report.update(token=entry['token'],proof=entry['proof'],binary=meta['binary'],input=meta['source'])
        save(out/(name+'.json'),report)
        info[name]=dict(flags=report['flags'],closest=report['closest'],checks=report['checks'],audit=sha(out/(name+'.json')))
        print(name,report['flags'],report['checks'],report['closest'],flush=True)
    save(out/'report.json',info)


if __name__=='__main__':
    audit(*[Path(a).resolve(strict=True) for a in sys.argv[1:]])
