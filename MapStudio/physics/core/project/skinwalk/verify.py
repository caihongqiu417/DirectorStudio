"""Independent checks with the project's NumPy/SciPy triangle routines."""
import argparse, csv, json, os, sys, tempfile
from pathlib import Path
from sample import BASE, HERE, write, env
os.environ.update(OMP_NUM_THREADS="1",OPENBLAS_NUM_THREADS="1",MKL_NUM_THREADS="1")
os.environ.setdefault("MAP_DIST",str(BASE))
sys.path.insert(0,str(HERE.parents[2]/"grasp"))
from clearance import narrow, pairs, np
from cloud import Cloud

def check(data,faces,frame):
    points=data.world[frame["tick"]]
    queries=[]
    contacts=set()
    nearest=[]
    witness=[]
    gaps=[]
    for result in frame['results']:
        nearest.append(result['near'])
        witness.append(result['points'])
        gaps.append(result['gapMm'])
        contacts.update(map(tuple,result['pairs']))
    # Test every recorded closest pair and both witnesses independently.
    a,b=points[faces[np.array(nearest).T]].astype(float)
    p,q=np.moveaxis(np.array(witness),1,0)
    discrepancy=np.max(np.abs(1000*np.sqrt(narrow(a,b)[0])-gaps))
    witnessError=np.max(np.abs(1000*np.linalg.norm(p-q,axis=1)-gaps))
    for v,t in [(p,a),(q,b)]:
        witnessError=max(witnessError,1000*np.sqrt(narrow(np.repeat(v[:,None],3,axis=1),t)[0]).max())
    if discrepancy>1e-5 or witnessError>1e-5:raise ValueError((frame['tick'],discrepancy,witnessError))
    # A fresh broad phase over ALL faces. No limb, material or sampled hit mask.
    cutoff=data.propStart
    prop=points[faces[cutoff:]].astype(float)
    lo=prop.min((0,1))-1e-9
    hi=prop.max((0,1))+1e-9
    # Each bit represents one separating halfspace of the prop AABB.
    side=np.zeros(len(points),dtype=np.uint8)
    for j in range(3):
        side|=(points[:,j].astype(float)<lo[j]).astype('u1')<<(2*j)
        side|=(points[:,j].astype(float)>hi[j]).astype('u1')<<(2*j+1)
    x,y,z=faces[:cutoff].T
    keep=np.flatnonzero((side[x]&side[y]&side[z])==0)
    found=set()
    if len(keep):
        actor=points[faces[keep]].astype(float)
        for i,j in pairs(actor,prop,1e-9):
            squared,_=narrow(actor[i],prop[j])
            hit=squared<=1e-18
            found.update(zip(keep[i[hit]].tolist(),(j[hit]+cutoff).tolist()))
    if found!=contacts:raise ValueError(("Pair set mismatch",frame["tick"],len(found),len(contacts),list(found^contacts)[:5]))
    return len(contacts),len(gaps),float(discrepancy),float(witnessError)

def verify(folder):
    folder=folder.resolve(strict=True)
    if folder.parent!=BASE.resolve() or not folder.name.startswith("audit-"):raise ValueError("Choose a private audit")
    work=Path(tempfile.mkdtemp(prefix="checked-",dir=BASE))
    env(work)
    print(work,flush=True)
    summary=json.loads((folder/"summary.json").read_text("utf8"))
    source=BASE/summary["sample"]
    report=dict(source=folder.name,clips={})
    with (work/"frames.csv").open("x",encoding="utf-8-sig",newline="") as file:
        w=csv.writer(file)
        w.writerow(["作品","帧","最近间隙毫米","最近材质","部位","演员面","道具面","相交对数","左脚毫米","左胫毫米","右脚毫米","右胫毫米"])
        for label,meta in summary["clips"].items():
            c=Cloud(source/label)
            faces=np.vstack(c.chunks)
            c.propStart=sum(len(tri) for info,tri in zip(c.materials,c.chunks) if info[0])
            groups=json.loads((folder/(label+".labels.json")).read_text("utf8"))["groups"]
            results=[]
            for text in (folder/(label+".jsonl")).read_text("utf8").splitlines():
                frame=json.loads(text)
                row=check(c,faces,frame)
                results.append(row)
                zones={}
                records=frame["results"]
                for group,item in zip(groups,records,strict=True):
                    z=group["zone"]
                    zones[z]=min(zones.get(z,np.inf),item["gapMm"])
                n=min(range(len(groups)),key=lambda k:records[k]["gapMm"])
                near=records[n]
                w.writerow([meta["name"],frame["tick"],near["gapMm"],groups[n]["material"],groups[n]["zone"],
                    *near["near"],row[0],*(zones.get(z) for z in ("LeftFoot","LeftShin","RightFoot","RightShin"))])
            pairs_,gaps,errors,points=zip(*results)
            if len(results)!=meta["frames"] or sum(pairs_)!=meta["all"]["pairs"]:raise ValueError("Incomplete results")
            report["clips"][label]=dict(frames=len(results),pairs=sum(pairs_),nearestChecks=sum(gaps),
                largestDiscrepancyMm=max(errors),largestWitnessErrorMm=max(points))
            print(label,report["clips"][label],flush=True)
    write(work/"checked.json",report)
    return work

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("audit",type=Path)
    verify(BASE/p.parse_args().audit)
