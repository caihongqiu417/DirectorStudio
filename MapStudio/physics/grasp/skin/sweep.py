"""Second pass over measured subframe crossings. Freeze the supporting hand."""
from setup_skin import RUN, OUT, load, save
from take import Take, cases, np, MM, R
from kinematics import unit, length, regions, region_planes, optimize_swivel, wrist_path
from plan import export
import sys


def refine(take,test,shot,settings,base):
    cue=test["cue"]
    geo=load(RUN/f"{take.index}-geometry.json")
    normals=[unit(np.array(next(a["normal"] for a in geo["anchors"] if a["id"]==cue[k]["anchor"]))/geo["scale"])
             for k in ("giver","receiver")]
    hits=load(OUT/f"{take.index}-between.json")[base]
    raw=take.joints("before")
    rig=take.joints(base)
    intervals=set()
    for hit in hits:
        t=int(hit["frame"])
        owner=take.owner[t]
        if owner is None or take.owner[t+1]!=owner:
            continue
        free=next(j for j in take.active if j!=owner)
        if any(str(free) in pair.split("-") for pair in hit["hits"]):
            intervals.add((t,free,owner))
    cache={}
    for t,(parts,points) in enumerate(take.meshes(base)):
        if any(t in (k,k+1) for k,_,_ in intervals):
            cache[t]={i:regions(parts[i],points[i]) for i in take.active}
    maps={i:{} for i in take.active}
    for t,moving,owner in sorted(intervals):
        def pair(k):
            return cache[k][moving],cache[k][owner]+[take.prop[k].reshape(-1,3)]
        rot=R.from_quat(take.rows[t]["rotation"]).as_matrix()
        normal=rot@normals[take.active.index(moving)]
        axis=unit(rig[t,moving,2,:3]-rig[t,moving,0,:3])
        # Slerp can deviate from the chord by at most r*(1-cos(theta/2)).
        angle=(R.from_quat(take.rows[t+1]["rotation"])*R.from_matrix(rot).inv()).magnitude()
        margin=length(take.tri).max()*(1-np.cos(angle/2))+settings["sweepGapMm"]/MM
        planes=region_planes(*pair(t),rot,normal,axis,settings["axisPairs"],margin,pair(t+1))
        for k in (t,t+1):
            maps[moving].setdefault(k,[]).extend(planes)
        print(take.name,t,t+1,"bound mm",round(max(d for _,d in planes)*MM,3),flush=True)
    for i in take.active:
        edit={k["tick"]:k for k in shot["keys"] if k["hand"]==take.order[i]}
        selected=np.array(sorted(edit))
        free=np.array([k for k in selected if take.owner[k]!=i])
        assert set(maps[i]).issubset(set(free))
        if not maps[i]:
            continue
        desired=wrist_path(rig[:,i],free,maps[i],take.fps,
                           dict(settings,acceleration=0,tauSeconds=settings["sweepSeconds"]))
        swivel=optimize_swivel(raw[:,i],desired,selected,settings)
        print("extra wrist motion mm",round(max(length(desired-rig[:,i,2,:3]))*MM,3))
        for tick,k in edit.items():
            if tick in free:
                k["wrist"]=desired[tick].tolist()
            k["swivelDeg"]=float(np.degrees(swivel[tick]))


if __name__=="__main__":
    base="final"
    project=load(OUT/base/"project.json")
    project["settings"].update(sweepGapMm=1.2,sweepSeconds=.067)
    for case,shot in zip(cases(),project["takes"],strict=True):
        refine(Take(case),case,shot,project["settings"],base)
    export(project,sys.argv[1])
