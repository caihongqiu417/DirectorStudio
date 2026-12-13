import json, tempfile, unittest
from pathlib import Path
from check import BASE, choose, describe, fill_world, np, validate_steps

def sample():
    frames=[dict(id="crate",tick=t,position=[t,0,0],rotation=[0,0,0,1],scale=[1,1,1]) for t in range(3)]
    subs=[]
    for f in frames:
        for k in [1,2]:
            s=dict(f,step=k,steps=2,impulses=[])
            if k==1:s["position"]=[f["tick"]-.25,0,0]
            if k==2 and f["tick"]==1:s["impulses"].append(dict(joint="LeftFoot",impulse=.3))
            subs.append(s)
    hit=dict(tick=1,contacts=[dict(joint="LeftFoot",target="crate",step=1,impulse=.3)])
    return dict(frames=frames,subframes=subs,hits=[hit])

class Subframes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        base=BASE/"sub"
        base.mkdir(exist_ok=True,parents=True)
        cls.root=Path(tempfile.mkdtemp(prefix="tests-",dir=base))
        print(cls.root)

    def test_gap_and_impulse_are_independent(self):
        seq,events,ticks=choose(sample(),"crate",3,0,False)
        self.assertEqual(ticks,[1])
        path=self.root/"vertices"
        base=np.array([[[0,0,0],[0,0,0]],[[2,0,0],[0,0,0]],[[4,0,0],[0,0,0]]],dtype="<f4")
        fill_world(path,base,1,np.zeros((1,3)),seq,"crate")
        points=np.fromfile(path,"<f4").reshape(3,2,3)
        np.testing.assert_allclose(points[:,:,0],[[0,0],[1,-.75],[2,-1]])
        traces=self.root/"raw.jsonl"
        with traces.open("x",encoding="utf8") as f:
            for i,d in enumerate([12.,0.,8.]):
                q=dict(gapMm=d,pairs=[[0,1]] if not d else [],near=[0,1],points=[[0,0,0],[0,d*.001,0]])
                f.write(json.dumps(dict(tick=i,results=[q]))+"\n")
        rows,summary=describe(traces,seq,[dict(zone="LeftFoot",material="boot")],events,ticks,24)
        self.assertEqual(summary["minimum"]["basis"],"linear")
        self.assertEqual(summary["observations"][0]["firstObservedStep"],1)
        self.assertEqual(summary["resolved"][0]["step"],2)
        self.assertEqual(summary["resolved"][0]["gapMm"],8.)
        self.assertAlmostEqual(rows[1]["timeSec"],1/48)
        self.assertEqual(summary["onFrames"]["gapMm"],8.)

    def test_require_complete_solver_steps(self):
        d=sample()
        d["subframes"].pop(3)
        with self.assertRaises(ValueError):validate_steps(d,"crate",3)
        d=sample()
        d["subframes"][-1]["position"]=[1,1,1]
        with self.assertRaises(ValueError):validate_steps(d,"crate",3)
        d=sample()
        d["subframes"][-1]["rotation"]=[0,0,0,-1]
        self.assertEqual(choose(d,"crate",3,1,True)[2],[0,1,2])

if __name__=="__main__":
    unittest.main()
