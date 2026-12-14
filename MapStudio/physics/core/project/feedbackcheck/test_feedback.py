"""Geometry invariants for the feedback audit. No private input needed."""
import unittest
import numpy as np

from skin import rotation, slerp
from audit_feedback import contact_summary, shape_gap
from legs import limb_pairs


class FeedbackTest(unittest.TestCase):
    def test_half_rotation_and_quaternion_sign(self):
        start = np.array([0., 0, 0, 1])
        end = np.array([0., 0, np.sqrt(.5), np.sqrt(.5)])
        for right in (end,-end):
            p = rotation(slerp(start,right,.5))@[1., 0., 0.]
            np.testing.assert_allclose(p, [np.sqrt(.5),np.sqrt(.5),0.], atol=1.e-12)
        np.testing.assert_allclose(rotation(slerp(end,-end,.75)),rotation(end))

    def test_capsule_coverage(self):
        shape = dict(a=[0.,0.,0.],b=[.4,0.,0.],radius=.035)
        self.assertAlmostEqual(shape_gap([.1,.100,0.],[shape]),65.)
        self.assertAlmostEqual(shape_gap([.4,.012,0.],[shape]),-23.)
        shape['b'] = shape['a']
        self.assertAlmostEqual(shape_gap([.1,0.,0.],[shape]),65.)

    def test_between_frames_does_not_pass(self):
        rows = [dict(tick=int(np.ceil(t)),step=1,timeFrame=t,bone='RightFoot',face=2,
                     gapMM=abs(.5-t)-.1,pairs=int(t==.5)) for t in (0.,.5,1.)]
        self.assertEqual(contact_summary(rows[::2])['inside'],0)
        self.assertEqual(contact_summary(rows)['intervals'],[[.5,.5]])

    def test_actual_limb_crossing(self):
        class Rig:
            by_group = {s+k:np.array([i]) for i,(s,k) in enumerate(
                [(s,k) for s in ('Left','Right') for k in ('Thigh','Shin','Foot')])}
            faces = np.arange(18).reshape(-1,3)
        xyz = np.vstack([np.array([[0.,0.,0.],[.2,0.,0.],[0.,.2,0.]])+i for i in range(6)])
        self.assertFalse(limb_pairs(Rig, xyz))
        xyz[12:15] = [[.05,.05,-1.],[.05,.05,1.],[.15,.05,1.]]
        result = limb_pairs(Rig, xyz)
        self.assertEqual(result['LeftThigh-RightShin']['count'],1)


if __name__=='__main__':
    unittest.main()
