"""Preview world-space offsets for the free wrist, with picked-up hands pinned.

This is a rigid translation of a recorded patch. The result still needs arm IK,
skinning and a second collision test after host-side evaluation.
"""
from readback import OUT, SOURCE, load, write, topology, poses, integer, np, R
from clearance import pairs, narrow


def plane(moving,fixed,margin,count=192):
    # Sample separating axes of the two convex hulls. Translating by the
    # projection overlap suffices but can overestimate the shortest path.
    k=np.arange(count)
    y=(k+.5)*2/count-1
    r=np.sqrt(1-y*y)
    az=k*np.pi*(3-np.sqrt(5))
    axes=np.stack((r*np.cos(az),y,r*np.sin(az)))
    gap=(fixed@axes).max(0)-(moving@axes).min(0)
    i=gap.argmin()
    return axes[:,i],max(0.,float(gap[i]+margin))


def smooth(length,free,limits,seconds,fps):
    # Least squared offset, speed and acceleration, subject to one-sided
    # separation constraints. Solve the nonnegative dual by coordinate descent.
    out=np.zeros((length,3))
    if not limits:
        return out
    identity=np.eye(length)
    d=np.diff(identity,axis=0)*fps*seconds
    dd=np.diff(d,axis=0)*fps*seconds
    energy=identity+d.T@d+dd.T@dd
    inverse=np.zeros_like(energy)
    mask=np.ix_(free,free)
    inverse[mask]=np.linalg.inv(energy[mask])
    keys=np.array(list(limits))
    normals=np.stack([a for a,_ in limits.values()])
    bound=np.array([b for _,b in limits.values()])
    gram=inverse[np.ix_(keys,keys)]*(normals@normals.T)
    dual=np.zeros(len(keys))
    for _ in range(1000):
        for i in range(len(keys)):
            dual[i]=max(0.,dual[i]+(bound[i]-gram[i]@dual)/gram[i,i])
        if np.max(bound-gram@dual)<1e-9:
            break
    return inverse[:,keys]@(normals*dual[:,None])


def crossings(a,b):
    if np.any(a.min((0,1))>b.max((0,1))) or np.any(b.min((0,1))>a.max((0,1))):
        return 0
    return sum(int(narrow(a[i],b[j])[1].sum()) for i,j in pairs(a,b,1e-8))


def solve(frames,faces,free,initial,fps,margin=.001,seconds=.055):
    limits={}
    def protect(i,include_prop):
        h,other,prop=frames[i]
        limits[i]=plane(h,np.vstack((other,prop)) if include_prop else other,margin)
    for i in initial:
        protect(i,False)
    for _ in range(5):
        offsets=smooth(len(frames),free,limits,seconds,fps)
        changes=[]
        for i in free:
            if np.linalg.norm(offsets[i])<1e-6:
                continue
            h,other,prop=frames[i]
            tri=(h+offsets[i])[faces[0]]
            hands=crossings(tri,other[faces[1]])
            obj=crossings(tri,prop[faces[2]])
            if hands or obj:
                changes.append(i)
        if not changes:
            return offsets
        for i in changes:
            protect(i,True)
    raise ValueError("Unresolved crossing after refinement")


def unpack(take,selected):
    # Hand stream is Unity left-handed. Return arrays in the common world frame.
    with (SOURCE/(take["name"]+"-三角面.bin")).open("rb") as f:
        n,m=integer(f),integer(f)
        points=np.fromfile(f,"<f4",n*3).reshape(-1,3)*[-1,1,1]
        prop=np.fromfile(f,"<i4",m).reshape(-1,3)
    frames,faces=[],[]
    with (SOURCE/(take["name"]+"-四手.bin")).open("rb") as f:
        hands=[topology(f) for _ in take["order"]]
        for j in selected:
            offsets=np.cumsum([0]+[len(p[1]) for p in hands[j]])
            faces.append(np.vstack([p[2]+offsets[k] for k,p in enumerate(hands[j])]))
        assert integer(f)==len(take["rows"])
        for row in take["rows"]:
            pos=[poses(f,h) for h in hands]
            b=row["body"]
            obj=R.from_quat(b["rotation"]).apply(points)+b["position"]
            frames.append([np.vstack(pos[j])*[-1,1,1] for j in selected]+[obj])
    return frames,faces+[prop]


def build(take,review):
    actors=[s.rsplit(" ",1) for s in take["order"]]
    selected=[]
    for e in review["events"]:
        if e["type"] in ("grasp.acquire","grasp.transfer"):
            selected.append(actors.index([e["actorId"],e["side"][0].upper()]))
    if len(selected)!=2:
        raise ValueError("Expected a single transfer in the review fixture")
    frames,faces=unpack(take,selected)
    result=[]
    for j,slot in enumerate(selected):
        actor,side=actors[slot]
        free=[r["tick"] for r in review["frames"] if r["owner"] and r["owner"]!=actor
              and not any(s["actorId"]==actor for s in r["support"])]
        initial=[t for t in free if take["rows"][t]["check"]["hands"]["trianglePairs"]]
        order=[j,1-j,2]
        series=[[p[k] for k in order] for p in frames]
        offsets=solve(series,[faces[k] for k in order],free,initial,take["fps"])
        for t,v in enumerate(offsets):
            if np.linalg.norm(v)>=1e-6:
                result.append(dict(tick=t,actorId=actor,side={"R":"right","L":"left"}[side],offset=v.tolist()))
    rows=[]
    for i,(a,b,prop) in enumerate(frames):
        moved=[a,b]
        for edit in result:
            if edit["tick"]==i:
                k=next(k for k,id in enumerate(selected) if actors[id][0]==edit["actorId"])
                moved[k]=moved[k]+edit["offset"]
        raw=take["rows"][i]["check"]
        pairs0=crossings(a[faces[0]],b[faces[1]])
        assert pairs0==raw["hands"]["trianglePairs"]
        pairs1=crossings(moved[0][faces[0]],moved[1][faces[1]])
        obj=[crossings(moved[k][faces[k]],prop[faces[2]]) for k in range(2)]
        rows.append(dict(tick=i,original=pairs0,preview=pairs1,
                         originalObject=[raw["surfaces"][k]["trianglePairs"] for k in selected],
                         previewObject=obj))
    peak=max(np.linalg.norm(e["offset"]) for e in result) if result else 0
    return dict(name=take["name"],peakMm=peak*1000,track=result,rows=rows)


if __name__=="__main__":
    data=[]
    for take,review in zip(load(OUT/"baseline.json"),load(OUT/"edited.frames.json")):
        assert take["name"]==review["name"]
        info=build(take,review)
        print(take["name"],info["peakMm"],sum(s["preview"] for s in info["rows"]),flush=True)
        data.append(info)
    write("avoid.json",data)
