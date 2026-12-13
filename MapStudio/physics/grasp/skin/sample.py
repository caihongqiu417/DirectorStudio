"""Extra temporal queries and offline camera rasterization on one CPU worker."""
from setup_skin import OUT, HERE, load, save, REVERSED, REFLECTED, GEOMETRY
from take import Take, cases, np, world, R
from audit import DOT, UNITY, build
from scipy.spatial.transform import Slerp
import json,os,struct,subprocess,sys


def compile_exe(name):
    text=(OUT/"distance.rsp").read_text("utf8")
    text=text.replace("-out:Distance.dll","-out:"+name+".dll")
    text+='\n-main:'+name+'\n"'+str(HERE/(name+".cs"))+'"'
    (OUT/(name+".rsp")).write_text(text,"utf8")
    subprocess.run([DOT,UNITY/"DotNetSdkRoslyn/csc.dll","-noconfig","@"+name+".rsp"],cwd=OUT,check=True)
    save(name+".runtimeconfig.json",load(OUT/"Distance.runtimeconfig.json"))


def between(take,jobs,attached=False):
    pos=np.array([r["position"] for r in take.rows])
    rot=Slerp(np.arange(take.n),R.from_quat([r["rotation"] for r in take.rows]))
    times=(np.arange(take.n-1)[:,None]+[.25,.50,.75]).ravel()
    obj=OUT/f"{take.index}-sub-object.bin"
    transform=OUT/f"{take.index}-owner.bin"
    with obj.open("wb") as f,transform.open("wb") as stream:
        f.write(struct.pack("<i",take.tri.size//3))
        for t,q in zip(times,rot(times).as_quat()):
            p=pos[int(t)]+(t%1)*(pos[int(t)+1]-pos[int(t)])
            world(take.tri,dict(position=p,rotation=q)).astype("<f8").tofile(f)
            # Optional sensitivity check for the chord error of rotating props.
            # Use object-space lerp only while ownership is unchanged.
            k=int(t)
            owner=take.owner[k]
            if owner is None or owner!=take.owner[k+1]:
                stream.write(struct.pack("<i",-1))
            else:
                stream.write(struct.pack("<i",owner))
                for index in [k,k+1]:
                    a=(R.from_quat(q)*rot(index).inv()).as_matrix()
                    np.vstack((a,p-a@pos[index])).astype("<f8").tofile(stream)
    suffix="attached" if attached else "between"
    dest=f"{take.index}-{suffix}.json"
    result=load(OUT/dest) if (OUT/dest).exists() else {}
    for job in jobs:
        mesh=OUT/job/f"{take.index}-mesh.bin"
        file=OUT/job/f"{take.index}-{suffix}.jsonl"
        args=[DOT,"Between.dll",mesh,obj,file]
        subprocess.run(args+([transform] if attached else []),cwd=OUT,check=True)
        rows=[json.loads(s) for s in file.read_text("utf8").splitlines()]
        assert [r['frame'] for r in rows]==list(times)
        result[job]=[r for r in rows if r["hits"]]
        print(take.name,job,suffix,len(rows),"with crossings",len(result[job]),result[job][:4],flush=True)
    save(dest,result)


def views(take,job):
    centers=np.array([r["position"] for r in take.ref])+[0,.018,.037]
    source=GEOMETRY.get(job,job)
    folder=OUT/job
    if job in REFLECTED:
        centers=centers*[-1,1,1]+[.375,0,-.25]
    if job in REVERSED:
        centers=centers[::-1]
    camera=folder/f"{take.index}-centers.bin"
    centers.astype("<f8").tofile(camera)
    mesh=OUT/source/f"{take.index}-mesh.bin"
    obj=folder/f"{take.index}-object.bin"
    rgb=folder/f"{take.index}-views.rgb"
    subprocess.run([DOT,"Draw.dll",mesh,obj,camera,rgb,"mirror" if job in REFLECTED else job],cwd=OUT,check=True)
    assert rgb.stat().st_size==take.n*2*218*400*3
    print(take.name,job,"views",take.n,flush=True)


if __name__=="__main__":
    os.environ["DOTNET_PROCESSOR_COUNT"]="1"
    build()
    for task in sys.argv[1:]:
        compile_exe({"Swept":"Between","Attached":"Between","Playback":"Draw"}.get(task,task))
        for case in cases():
            take=Take(case)
            if task=="Between":
                between(take,["before","final"])
            if task=="Swept":
                between(take,["swept"])
            if task=="Attached":
                between(take,["swept"],True)
            if task=="Draw":
                for label in ("before","first","final","reverse","mirror","moved"):
                    views(take,label)
            if task=="Playback":
                for label in ("swept","rewind","swap","miss"):
                    views(take,label)
