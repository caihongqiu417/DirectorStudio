import unittest
from diagnose import recover, undo, Rotation, norm, turns, np


class Recover(unittest.TestCase):
    def test_weighted_arm(self):
        a = np.array([-550.,10.,24.])
        e = np.array([180.,56.,13.])
        w = np.array([217.,-68.,-58.])
        hand = Rotation.from_rotvec([.1,-.2,.35])
        def pose(t):
            u = Rotation.from_rotvec([.2,-.3,.55])*Rotation.from_rotvec(np.array([.2,.1,.05])*t)
            l = Rotation.from_rotvec([.4,.1,.05])*Rotation.from_rotvec(np.array([-.1,.03,.2])*t)
            b = a+u.apply(e)
            return a,b,b+(u*l).apply(w),u,l,hand
        for t in [0.,.15,.6,.93]:
            self.assertLess(norm(undo(pose(1.),pose(t),t)-pose(0.)[2]),1.e-8)
        self.assertLess(turns(recover(pose(1.)[3],Rotation.from_quat(-pose(.4)[3].as_quat()),.4),
                              pose(0.)[3]),1.e-8)

    def test_indeterminate(self):
        with self.assertRaisesRegex(Exception,'identifiable'):
            recover(Rotation.identity(),Rotation.identity(),1.)
        with self.assertRaisesRegex(Exception,'non-unique'):
            recover(Rotation.identity(),Rotation.from_rotvec([1.,.5,0.]),.8)


if __name__=='__main__':
    unittest.main()
