"""Small moving and static CPU fixtures, independent of Unity and local assets."""
import json, tempfile, unittest, zipfile
from pathlib import Path
from sample import BASE, write, command, prop_id
from cloud import Cloud, np
from audit import compile_cpu, layout, summarize
from verify import check
from offline import rebuild

class TestMeasurements(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        BASE.mkdir(exist_ok=True,parents=True)
        cls.work=Path(tempfile.mkdtemp(prefix="tests-",dir=BASE))
        cls.dll=compile_cpu(cls.work)
        print(cls.work,flush=True)

    def test_select(self):
        p=self.work/"multi.directorpack"
        with zipfile.ZipFile(p,"x") as z:
            z.writestr("project.director",json.dumps(dict(props=[
                dict(id="a",motion=[1]),dict(id="b",motion=[2]),dict(id="fixed",motion=[])])))
        with self.assertRaises(ValueError):prop_id(p,None)
        self.assertEqual("b",prop_id(p,"b"))
        self.assertEqual("fixed",prop_id(p,"fixed"))
        with self.assertRaises(ValueError):prop_id(p,"absent")

    def test_mirrored_rigid_motion(self):
        # SDK yaw +90 becomes Unity yaw -90. Scale first, then rotate.
        local=np.array([[1,0,0],[0,0,1],[0,1,0]],float)
        rows=[dict(tick=0,id="box",rotation=[0,1,0,1],position=[1,2,3],scale=[2,3,4])]
        actual=rebuild(local,rows,"box",1)
        np.testing.assert_allclose(actual,[ [[-1,2,5],[-5,2,3],[-1,5,3]] ],atol=1e-12)
        with self.assertRaises(ValueError):rebuild(local,rows,"other",1)
        with self.assertRaises(ValueError):rebuild(local,rows,"box",2)
        with self.assertRaises(ValueError):rebuild(local,[dict(rows[0],scale=[1,1,0])],"box",1)
        with self.assertRaises(ValueError):rebuild(local,[dict(rows[0],rotation=[0,0,0,0])],"box",1)

    def test_nonuniform_geometry_and_reordered_limbs(self):
        # The nearest lower limb swaps sides. One intersection is coplanar,
        # another crosses a plane without any pair of coincident vertices.
        stem=self.work/"fixture"
        part=dict(vertexCount=3,triangleCounts=[1],renderer="plane")
        parts=[dict(**part,materials=["part"],actor=a) for a in ("a","a","")]
        write(stem.with_suffix(".json"),dict(fps=30,duration=4,parts=parts,
            joints=["a/LeftFoot"],jointPositions=[dict(x=1,y=2,z=3)]*4))
        with stem.with_suffix(".top").open("xb") as f:
            for zone in ([2,1,1],[2,2,3],[0,0,0]):
                np.array(zone,"u1").tofile(f)
                np.arange(3,dtype="<i4").tofile(f)
        left=np.array([[0,0,0],[1,0,0],[0,1,0]],dtype=float)
        right=left+[3,0,0]
        high=left*.25+[.1,.1,.05]
        overlap=left*.25+[.1,.1,0]
        cross=np.array([[.2,.2,-1],[.2,.2,1],[.6,.6,1]])
        props=[high,overlap,cross+[3,0,0],high+[3,0,.1]]
        np.array([np.vstack((left,right,p)) for p in props],dtype="<f4").tofile(stem.with_suffix(".world"))
        c=Cloud(stem)
        self.assertEqual(c.points(0,"LeftFoot").shape,(2,3))
        self.assertEqual(c.joints.shape,(4,1,3))
        plan=self.work/"plan.idx"
        parts,groups=layout(c,plan)
        self.assertEqual([g["zone"] for g in groups],["LeftFoot","RightFoot"])
        out=self.work/"frames.jsonl"
        command(["dotnet",self.dll,plan,stem.with_suffix(".world"),out],self.work,self.work/"fixture.log")
        frames=[json.loads(line) for line in out.read_text("utf8").splitlines()]
        self.assertEqual([r["tick"] for r in frames],list(range(4)))
        c.propStart=2
        for f in frames:check(c,np.vstack(c.chunks),f)
        report=summarize(frames,groups)
        self.assertEqual(report["all"]["intersections"],[[1,1],[2,1]])
        self.assertEqual(report["byZone"]["RightFoot"]["minimum"]["tick"],2)
        self.assertAlmostEqual(frames[0]["results"][0]["gapMm"],50,places=4)
        self.assertAlmostEqual(frames[3]["results"][1]["gapMm"],150,places=4)

if __name__=="__main__":
    unittest.main()
