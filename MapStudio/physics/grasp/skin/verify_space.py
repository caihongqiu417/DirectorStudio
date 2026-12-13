"""Re-plan the second pass in a reflected, translated world and invert the edits."""
from setup_skin import OUT, load, save
from take import cases, Take, np, MM, R
from plan import trajectory
from kinematics import length, arm_pose


def verify(case,shot,settings):
    take=Take(case)
    mirror=np.diag([-1.,1.,1.])
    delta=np.array([.375,0.,-.25])
    a=trajectory(take,case,settings,mirror,delta)
    errors=[]
    for i in take.active:
        raw=take.joints("before")[:,i]
        data=np.array([k["wrist"]+k["rotation"]+[k["swivelDeg"]] for k in shot["keys"] if k["hand"]==take.order[i]])
        edited=np.flatnonzero(np.isfinite(a[:,i,0]))
        old=raw[edited]
        assert list(edited)==[k["tick"] for k in shot["keys"] if k["hand"]==take.order[i]]
        back=(a[edited,i,:3]-delta)@mirror.T
        new=a[edited,i,3:7]*[1,-1,-1,1]
        q=R.from_quat(new)*R.from_quat(data[:,3:7]).inv()
        target=arm_pose(old,data[:,:3],np.radians(data[:,7]))[0]
        elbow=arm_pose(old,back,-np.radians(a[edited,i,7]))[0]
        errors.append(dict(hand=take.order[i],wristMm=float(max(length(back-data[:,:3]))*MM),
                           wristDeg=float(np.degrees(q.magnitude().max())),
                           elbowMm=float(max(length(elbow-target))*MM)))
    print(take.name,errors,flush=True)
    return errors


if __name__=="__main__":
    project=load(OUT/"final/project.json")
    save("reflection.json",[verify(c,shot,project["settings"]) for c,shot in zip(cases(),project["takes"],strict=True)])
