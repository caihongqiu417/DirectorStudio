"""Build a separate, editable wrist and swivel track from a verified replay."""
from setup_skin import OUT, RUN, SOLVE, load, save
from take import Take, cases, world, np, R, MM
from kinematics import unit, length, arm_pose, wrist_path, optimize_swivel, support_plane, regions, region_planes
from pathlib import Path
import sys

DEFAULT={"tauSeconds":.081,"acceleration":.93,"axisPairs":80,"gapMm":.65,"bendDeg":60.,
         "swivelDeg":260.,"guardAll":True,"segmented":True,"lockAfterPickup":True}


def trajectory(take,test,settings,reflection=None,shift=None):
    basis=np.eye(3) if reflection is None else reflection
    shift=np.zeros(3) if shift is None else shift
    def xyz(p):
        return p@basis.T+shift
    arms=take.joints("before").copy()
    arms[:,:,:,:3]=xyz(arms[:,:,:,:3])
    arms[:,:,:,3:6]=arms[:,:,:,3:6]@basis.T*np.linalg.det(basis)
    cue=test["cue"]
    start=max(1,take.exchange-cue["approach"])
    stop=min(take.n-1,take.exchange+cue["release"])
    window=np.arange(start,stop)
    geo=load(RUN/f"{take.index}-geometry.json")
    normals=[unit(np.array(next(a["normal"] for a in geo["anchors"] if a["id"]==cue[k]["anchor"]))/geo["scale"])
             for k in ("giver","receiver")]
    planes={i:{} for i in take.active}
    for t,(parts,vertices) in enumerate(take.meshes("before")):
        owner=take.owner[t]
        if t not in window or owner not in take.active:
            continue
        slot=next(j for j in take.active if j!=owner)
        row=take.rows[t]
        if not (row["handPairs"] or row["corrected"]["handToObject"][slot]["pairs"] or settings["guardAll"]):
            continue
        moving=xyz(np.vstack(vertices[slot]))
        fixed=xyz(np.vstack([*vertices[owner],take.prop[t].reshape(-1,3)]))
        if np.any(moving.min(0)-fixed.max(0)>.14) or np.any(fixed.min(0)-moving.max(0)>.14):
            continue
        rotation=basis@R.from_quat(row["rotation"]).as_matrix()
        normal=rotation@normals[take.active.index(slot)]
        axis=unit(arms[t,slot,2,:3]-arms[t,slot,0,:3])
        if settings["segmented"]:
            a=[xyz(p) for p in regions(parts[slot],vertices[slot])]
            b=[xyz(p) for p in regions(parts[owner],vertices[owner])]+[xyz(take.prop[t].reshape(-1,3))]
            group=region_planes(a,b,rotation,normal,axis,settings["axisPairs"],settings["gapMm"]/MM)
            if group:
                planes[slot][t]=group
        else:
            u,d=support_plane(moving,fixed,rotation,normal,axis,settings["axisPairs"],settings["gapMm"]/MM)
            if d>-.08:
                planes[slot][t]=[(u,d)]
    target=np.full((take.n,len(take.order),8),np.nan)
    for i in take.active:
        arm=arms[:,i]
        free=np.array([t for t in window if take.owner[t] in take.active and take.owner[t]!=i])
        wrist=wrist_path(arm,free,planes[i],take.fps,settings)
        # After pickup preserve the receiving arm's authored recovery exactly.
        selected=free if settings["lockAfterPickup"] and i==take.owner[take.exchange] else window
        theta=optimize_swivel(arm,wrist,selected,settings)
        elbow,upper,fore=arm_pose(arm,wrist,theta)
        print(take.name,take.order[i],"planes mm",[(t,round(max(d for u,d in group)*MM,2)) for t,group in planes[i].items()])
        print("peak offset mm",round(max(length(wrist-arm[:,2,:3]))*MM,3),"swivel deg",round(max(abs(np.degrees(theta))),3),
              "elbow mm",round(max(length(elbow-arm[:,1,:3]))*MM,3))
        target[selected,i,:3]=wrist[selected]
        target[selected,i,3:7]=arm[selected,2,3:]
        target[selected,i,7]=np.degrees(theta[selected])
    return target


def export(project,job):
    if not job.isalnum() or job in ("archive","source","before"):
        raise ValueError("Invalid output label")
    dest=OUT/job
    dest.mkdir(exist_ok=True)
    for shot in project["takes"]:
        a=np.full((shot["length"],len(shot["order"]),8),np.nan,dtype="<f4")
        for k in shot["keys"]:
            t,i=k["tick"],shot["order"].index(k["hand"])
            a[t,i]=[*k["wrist"],*k["rotation"],k["swivelDeg"]]
            assert np.all(np.isfinite(a[t,i]))
        a.tofile(dest/f"{shot['index']}-targets.bin")
    save(job+"/project.json",project)


if __name__=="__main__":
    job=sys.argv[1]
    if len(sys.argv)>2 and Path(sys.argv[2]).is_file():
        project=load(Path(sys.argv[2]))
        if job=="undo":
            for shot in project["takes"]:
                shot["keys"]=[]
        export(project,job)
    else:
        import json
        settings={**DEFAULT,**(json.loads(sys.argv[2]) if len(sys.argv)>2 else {})}
        project=dict(settings=settings,run=RUN.name,solve=SOLVE.name,mode="preview",takes=[])
        for test in cases():
            take=Take(test)
            track=trajectory(take,test,settings)
            keys=[dict(tick=int(t),hand=take.order[i],wrist=v[:3].tolist(),rotation=v[3:7].tolist(),swivelDeg=v[7])
                  for t,i in np.argwhere(np.isfinite(track[:,:,0])) for v in [track[t,i]]]
            project["takes"].append(dict(index=take.index,length=take.n,order=take.order,name=take.name,keys=keys))
        export(project,job)
