"""Compare complete cached Player meshes. Usage: audit.py sample-<id>."""
import argparse, hashlib, json, os, shutil, struct, subprocess, tempfile, time
from pathlib import Path
from sample import env, HERE, BASE, write, sha, command
from cloud import Cloud, ZONE, np

def compile_cpu(out):
    env(out)
    os.environ.update(DOTNET_NOLOGO="1",DOTNET_SKIP_FIRST_TIME_EXPERIENCE="1",DOTNET_TieredCompilation="0",
        DOTNET_GENERATE_ASPNET_CERTIFICATE="false",DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE="1")
    def query(kind):
        return subprocess.check_output(["dotnet","--list-"+kind],cwd=out,text=True).splitlines()
    sdk=query("sdks")[-1]
    major=int(sdk.split(".")[0])
    if major<8:raise RuntimeError("Requires .NET SDK 8 or newer")
    csc=Path(sdk.split("[")[1].strip("]"))/sdk.split()[0]/"Roslyn/bincore/csc.dll"
    line=next(v for v in query("runtimes") if v.startswith("Microsoft.NETCore.App "+str(major)+"."))
    version=line.split()[1]
    runtime=Path(line.split("[")[1].strip("]"))/version
    write(out/"Distance.runtimeconfig.json",dict(runtimeOptions=dict(framework=dict(name="Microsoft.NETCore.App",version=version))))
    options=["-nologo","-nostdlib+","-target:exe","-optimize+","-parallel-","-out:Distance.dll"]
    options+=['-r:"'+str(p)+'"' for p in sorted(runtime.glob("System*.dll")) if not p.name.endswith(".Native.dll")]
    options+=['"'+str(HERE/"Distance.cs")+'"']
    (out/"distance.rsp").write_text("\n".join(options),"utf8")
    command(["dotnet",csc,"-noconfig","@distance.rsp"],out,out/"compile.log")
    command(["dotnet","Distance.dll","test"],out,out/"tests.log")
    return out/"Distance.dll"

def layout(c,dest):
    # Global face IDs follow renderer, submesh and then GetTriangles order.
    # Use the majority zone per triangle. Ties prefer a nonzero lower limb.
    groups={}
    props=[]
    parts=[]
    offset=0
    for (actor,material,renderer,sub),tri in zip(c.materials,c.chunks,strict=True):
        parts.append(dict(first=offset,count=len(tri),actor=actor,renderer=renderer,submesh=sub,material=material))
        ids=np.column_stack((tri,np.arange(offset,offset+len(tri),dtype="<i4")))
        offset+=len(tri)
        if not actor:
            props.append(ids)
            continue
        a,b,d=c.zones[tri].T
        label=np.where((a==b)|(a==d),a,np.where(b==d,b,np.maximum.reduce((a,b,d))))
        for zone in np.unique(label):
            groups.setdefault((actor,material,ZONE[zone]),[]).append(ids[label==zone])
    def put(f,chunks):
        f.write(struct.pack("<i",sum(map(len,chunks))))
        for x in chunks:x.astype("<i4",copy=False).tofile(f)
    with dest.open("xb") as f:
        f.write(struct.pack("<ii",len(c.world),c.world.shape[1]))
        put(f,props)
        f.write(struct.pack("<i",len(groups)))
        for chunks in groups.values():put(f,chunks)
    return parts,[dict(actor=a,material=m,zone=z,faces=sum(map(len,v))) for (a,m,z),v in groups.items()]

def summarize(frames,groups):
    def subset(indices):
        hits=[];counts=0;best=None
        for row in frames:
            tick=row['tick']
            n=sum(len(row['results'][k]['pairs']) for k in indices)
            if n:hits.append([tick,n]);counts+=n
            k=min(indices,key=lambda j:row['results'][j]['gapMm'])
            v=row['results'][k]
            if best is None or v['gapMm']<best['gapMm']:
                best=dict(tick=tick,group=k,gapMm=v['gapMm'],near=v['near'],points=v['points'])
        return dict(minimum=best,intersections=hits,pairs=counts)
    def summarize_key(key):
        return {value:subset([j for j,g in enumerate(groups) if g[key]==value]) for value in sorted({g[key] for g in groups})}
    return dict(all=subset(range(len(groups))),byZone=summarize_key('zone'),byMaterial=summarize_key('material'))

def evaluate(folder):
    folder=folder.resolve(strict=True)
    if folder.parent!=BASE.resolve() or not folder.name.startswith("sample-"):raise ValueError("Use a private sample directory")
    run=json.loads((folder/"run.json").read_text("utf8"))
    if not run["nullGfx"] or not run["rewindExact"]:raise ValueError("Incomplete readback")
    out=Path(tempfile.mkdtemp(dir=BASE,prefix="audit-"))
    print(out,flush=True)
    dll=compile_cpu(out)
    summary=dict(sample=folder.name,program=sha(HERE/"Distance.cs"),source=sha(HERE/"audit.py"),clips={})
    for label,source in run['sources'].items():
        start=time.perf_counter()
        c=Cloud(folder/label)
        if sha(c.stem.with_suffix(".directorpack"))!=source["sha256"]:raise ValueError("Input changed")
        plan=out/(label+".idx")
        parts,groups=layout(c,plan)
        write(out/(label+".labels.json"),dict(parts=parts,groups=groups))
        frames=out/(label+".jsonl")
        command(["dotnet",dll,plan,c.stem.with_suffix(".world"),frames],out,out/(label+".log"),1200)
        values=[json.loads(line) for line in frames.read_text("utf8").splitlines()]
        if [x['tick'] for x in values]!=list(range(len(c.world))):raise ValueError("Incomplete analysis")
        report=summarize(values,groups)
        summary["clips"][label]=dict(**source,frames=len(c.world),fps=c.fps,prop=c.data['prop'],**report,seconds=time.perf_counter()-start)
        print(label,source["name"],report["all"],round(time.perf_counter()-start,2),flush=True)
    write(out/"summary.json",summary)
    return out

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample",type=Path)
    args=parser.parse_args()
    evaluate(BASE/args.sample)
