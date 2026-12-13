"""Load private engine samples in the same right-handed frame as the rigid solve."""
from setup_skin import ROOT, SOURCE, RUN, SOLVE, OUT, load, save, REVERSED
from readback import topology, poses, integer, np, R
import hashlib

MM=1000.
X=np.array([-1.,1.,1.])


def cases():
    data=load(RUN/"report.json")
    assert hashlib.sha256((OUT.parent/"baseline.json").read_bytes()).hexdigest()==data["baselineSha256"]
    assert load(SOLVE/"solver.json")["settings"]["radiusMm"]==2
    return data["tests"]


def world(p,row):
    return p@R.from_quat(row["rotation"]).as_matrix().T+row["position"]


def turn(angles):
    q=R.from_quat(angles)
    return np.r_[0,np.degrees((q[1:]*q[:-1].inv()).magnitude())]


def angles(arms):
    root,elbow,wrist,middle=[arms[:,i,:3] for i in range(4)]
    fore=R.from_quat(arms[:,1,3:])
    hand=R.from_quat(arms[:,2,3:])
    def angle(a,b):
        norm=np.linalg.norm(a,axis=1)*np.linalg.norm(b,axis=1)
        return np.degrees(np.arccos(np.clip((a*b).sum(axis=1)/norm,-1,1)))
    return dict(bend=angle(wrist-elbow,middle-wrist),world=turn(hand.as_quat()),
                relative=turn((fore.inv()*hand).as_quat()),arm=turn(arms[:,0,3:]),
                elbow=angle(elbow-root,wrist-elbow),
                travelMm=np.r_[0,np.linalg.norm(np.diff(wrist,axis=0),axis=1)*MM],
                reachMm=(np.linalg.norm(elbow-root,axis=1)+np.linalg.norm(wrist-elbow,axis=1)
                         -np.linalg.norm(wrist-root,axis=1))*MM)


class Take:
    def __init__(self,test):
        self.index=i=test["index"]
        self.name=test["source"]["name"]
        self.fps=test["fps"]
        self.n=test["length"]
        geo=load(RUN/f"{i}-geometry.json")
        self.order=geo["order"]
        hands=[test["cue"][k] for k in ("giver","receiver")]
        self.active=[self.order.index(h["actor"]+" "+h["hand"][0].upper()) for h in hands]
        self.grips=np.array([next(a["local"] for a in geo["anchors"] if a["id"]==h["anchor"]) for h in hands])*geo["scale"]
        self.tri=np.vstack([np.array(p["vertices"]).reshape(-1,3)[np.array(p["triangles"]).reshape(-1,3)]
                         for p in geo["primitives"]])*geo["scale"]
        self.rows=load(SOLVE/f"{i}-audit.json")["rows"]
        self.raw=load(RUN/f"{i}-original.frames.json")
        self.ref=load(RUN/f"{i}-reference.frames.json")
        self.moved=load(RUN/f"{i}-moved.frames.json")
        self.owner=[next((j for j,h in zip(self.active,hands) if h["actor"]==row["owner"]),None) for row in self.rows]
        self.exchange=next(t for t,owner in enumerate(self.owner) if owner==self.active[1])
        self.prop=[world(self.tri,r) for r in self.rows]
        delta=np.array([r["offset"] for r in self.rows])
        other=np.array([r["offset"] for r in load(SOLVE/f"{i}-correction.json")["offsets"]])
        assert np.array_equal(delta,other)
        assert np.max(np.linalg.norm(delta,axis=1))<=.002
        for t,row in enumerate(self.rows):
            assert np.array_equal(row["position"],self.raw[t]["position"]+delta[t])
            assert row["rotation"]==self.raw[t]["rotation"]

    def joints(self,job):
        raw=np.fromfile(OUT/job/f"{self.index}-joints.bin","<f4").astype(float).reshape(self.n,4,8,7)
        raw*=np.array([-1,1,1,1,-1,-1,1])
        return raw[::-1] if job in REVERSED else raw

    def meshes(self,job):
        path=SOURCE/(self.name+"-四手.bin") if job=="archive" else OUT/job/f"{self.index}-mesh.bin"
        with path.open("rb") as f:
            parts=[topology(f) for _ in self.order]
            assert integer(f)==self.n
            stride=sum(len(labels) for h in parts for _,labels,_ in h)*12
            start=f.tell()
            for t in range(self.n):
                if job in REVERSED:
                    f.seek(start+(self.n-1-t)*stride)
                yield parts,[[p*X for p in poses(f,hand)] for hand in parts]

    def match(self,old,new):
        peak=0.
        for t,((p,a),(q,b)) in enumerate(zip(self.meshes(old),self.meshes(new))):
            if not t:
                for left,right in zip(p,q,strict=True):
                    for s,r in zip(left,right,strict=True):
                        assert s[0]==r[0] and np.array_equal(s[1],r[1]) and np.array_equal(s[2],r[2])
            for left,right in zip(a,b,strict=True):
                peak=max(peak,max(np.linalg.norm(x-y,axis=1).max() for x,y in zip(left,right,strict=True)))
        return float(peak*MM)


if __name__=="__main__":
    result=[]
    for item in cases():
        take=Take(item)
        arms=take.joints("before")
        peak=take.match("archive","before")
        print(take.name,"archive vs fresh, max mm",peak,flush=True)
        for j in take.active:
            a=angles(arms[:,j])
            print(take.order[j],list(a))
            for t in range(take.exchange-9,take.exchange+12):
                print(t,*[round(float(v[t]),2) for v in a.values()])
        result.append(dict(name=take.name,maximumMm=peak))
    save("validation.json",result)
