"""Run synthetic tests alone, or append the private project evidence directory."""
import unittest
from replay import (np, Rotation, norm, angle, lower_bound, move, envelope, load,
                    Path, sys)
from roll import normalize, model_for, pin_surface, route

ROOT = None


class Wrist(unittest.TestCase):
    def test_fold_angle_not_frame_speed(self):
        u = np.array([1.,0.,0.])
        v = Rotation.from_euler('z',166.,degrees=True).apply(u)
        self.assertAlmostEqual(float(angle(u,v)),166.)
        self.assertAlmostEqual(float(angle(v,v)),0.)

    def test_fixed_elbow_circle(self):
        a = np.array([[0.,0.,0.]])
        b = np.array([[80.,40.,0.]])
        c = np.array([[160.,0.,0.]])
        f = np.array([[-40.,16.,34.]])
        floor,radians,delta = lower_bound(a,b,c,f)
        q = Rotation.from_rotvec(normalize(c-a)*np.radians(radians)[:,None])
        best = a+q.apply(b-a)
        np.testing.assert_allclose(norm(best-b),delta)
        np.testing.assert_allclose(angle(c-best,f),floor)
        np.testing.assert_allclose(norm(c-best),norm(c-b))

    def test_two_bone(self):
        a = np.array([2.,7.,-3.])
        b = a+[100.,0.,0.]
        c = b+[0.,100.,0.]
        dest = a+[80.,65.,1.]
        elbow,swing = move(a,b,c,dest)
        np.testing.assert_allclose(elbow+swing.apply(c-b),dest)
        self.assertAlmostEqual(float(norm(b-a)),float(norm(elbow-a)))
        with self.assertRaisesRegex(ValueError,'external pole'):
            move(a,b,c,b)

    def test_weight(self):
        pose = dict(start=0,fadeIn=2,hold=1,fadeOut=2,weight=.5)
        j = dict(delayFrames=1,curve=[])
        self.assertEqual([envelope(pose,j,i) for i in range(7)],[0,0,.25,.5,.25,0,0])

    def test_real_flip_and_reverse(self):
        if ROOT is None:
            self.skipTest('requires the local cast recordings')
        d,c,bones,states,report = load(ROOT,'0')
        ticks = list(range(c['frame']-c['approach'],c['frame']+c['release']+1))
        q = np.diag([-1.,1.,1.])
        for slot,h in enumerate(states[0]['row']['hands']):
            if not any(h['actor']==c[r] and h['hand']==c[r+'Hand'] for r in ['giver','receiver']):
                continue
            m = pin_surface(ROOT,'0',states,ticks,slot,model_for(bones,states,slot))
            start,before,after = route(m,ticks,step=2.5)
            self.assertGreater(max(abs(start)),0.)
            a,e,w,f,u,l,r,p,n = m
            def point(x):
                return x@q+[73.,-14.,210.]
            def mirror(rot):
                return Rotation.from_matrix(q@rot.as_matrix()@q)
            other = (point(a),point(e),point(w),point(f),mirror(u),mirror(l),mirror(r),point(p),n@q)
            flipped,_,_ = route(other,ticks,step=2.5)
            reverse,_,_ = route(m,ticks[::-1],step=2.5)
            np.testing.assert_allclose(flipped,-start)
            np.testing.assert_allclose(reverse,start[::-1])
            for key in ['world','hinge','lower','local','wristStep','elbowStep']:
                self.assertLessEqual(max(after[key]),max(before[key])+.00011)


if __name__=='__main__':
    if len(sys.argv)>1 and not sys.argv[1].startswith('-'):
        ROOT = Path(sys.argv.pop(1)).resolve(strict=True)
    unittest.main()
