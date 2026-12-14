"""Small offline regressions for world comparisons, with no private footage."""
import copy
import unittest
import numpy as np
from scipy.spatial.transform import Rotation
from inspect_collar import (NAMES,XYZ,angle,difference,increase,planned,states,
                            stats,tradeoffs,turns,twist,unpack,vectors)


class Collar(unittest.TestCase):
    def setUp(self):
        self.cue = dict(giver='A',giverHand='Left')

    def test_reflect_position_and_rotation(self):
        q = Rotation.from_euler('xyz',[32,-68,110],degrees=True)
        src = [0.2,1.6,-0.15]
        frame = {j:dict(p=src,q=q.as_quat().tolist()) for j in NAMES}
        data = planned({},self.cue,[frame])
        p,r = data[('A','LeftShoulder')]
        np.testing.assert_allclose(p[0],[-200,1600,-150])
        np.testing.assert_allclose(r[0].as_matrix(),np.diag(XYZ)@q.as_matrix()@np.diag(XYZ))
        np.testing.assert_allclose(turns(r,Rotation.from_quat(-r.as_quat())),[0],atol=1e-10)

    def test_relative_rotation_and_bend(self):
        # Overall rotation alone cannot change fold, bend, or relative joint orientation.
        q = Rotation.from_euler('z',[[0],[4],[12]],degrees=True)
        points = dict(Shoulder=[0,0,0],UpperArm=[1,0,0],Forearm=[2,0,0],
                      Hand=[2,1,0],Middle1=[3,2,0])
        joints = {('A','Left'+name):(q.apply(p),q) for name,p in points.items()}
        m = stats(joints,self.cue)
        altered = dict(m,elbowRelativeStep=np.array([0,24.25,11]))
        risks = tradeoffs(m,altered,dict(fps=24,limitDps=576))
        self.assertEqual(risks['excess'],[dict(tick=1,degreesPerSecond=6.)])
        np.testing.assert_allclose(m['wristWorldStep'],[0,4,8])
        np.testing.assert_allclose(m['fold'],90)
        np.testing.assert_allclose(m['bend'],45)
        for name in ('wristRelativeStep','elbowRelativeStep','shoulderRelativeStep'):
            np.testing.assert_allclose(m[name],0,atol=1e-10)
        with self.assertRaisesRegex(ValueError,'zero bone'):
            angle(np.zeros(3),np.ones(3))

    def test_signed_twist_and_adjacent_tick(self):
        q = Rotation.from_euler('x',[[0],[15],[-5]],degrees=True)
        np.testing.assert_allclose(twist(q,np.tile([1,0,0],(3,1))),[0,15,-20])
        self.assertEqual(increase(np.array([3.,6.,7.]),np.array([3.001,5.,8.]))['ticks'],[2])

    def test_reject_missing_bad_or_repeated_joint(self):
        point = dict(name='LeftHand',source='Wrist',position=dict(x=0,y=1,z=0),
                     rotation=dict(x=0,y=0,z=0,w=1))
        world = dict(checkedReverse=2,duration=2,frames=[
            dict(tick=i,actors=[dict(id='A',joints=[copy.deepcopy(point)])]) for i in range(2)])
        unpack(world,2)
        for joints in ([],[point,point],[dict(point,source='Shoulder')]):
            bad = copy.deepcopy(world)
            bad['frames'][1]['actors'][0]['joints'] = joints
            with self.assertRaises(ValueError):
                unpack(bad,2)
        with self.assertRaises(ValueError):
            vectors([[0,1,0]],[[0,0,0,.1]])
        with self.assertRaises(ValueError):
            unpack(dict(world,checkedReverse=1),2)

    def test_limb_ownership_and_receiver_motion(self):
        joint = (np.zeros((2,3)),Rotation.identity(2))
        before = {name:joint for name in [('A','LeftHand'),('A','LeftThumb2'),('B','LeftHand'),
                                         ('A','RightHand'),('A','LeftShoulder')]}
        after = dict(before)
        after['B','LeftHand'] = (np.array([[0,0,0],[1,2,2]]),Rotation.identity(2))
        metrics,_ = difference(before,after,self.cue)
        np.testing.assert_allclose(metrics['receiverMm'],[0,3])
        for key in ('wristMm','fingersMm','otherMm','clavicleMm'):
            np.testing.assert_allclose(metrics[key],0)

    def test_reject_prop_or_hand_edit(self):
        hands = [dict(actor=a,hand=s,palm=dict(x=0,y=1,z=0),bend=30)
                 for a in 'AB' for s in ('Left','Right')]
        row = dict(tick=0,hands=hands,owner='B',contact=True,position={},rotation={},scale={},
                   reachable=True,authored={},authoredRotation={},description='',gripApplied=False,
                   skinCalibrated=False)
        src = [dict(row=row)]
        def check(item):
            states(src,[dict(row=item)],self.cue,dict(bend=[30]),1)
        check(copy.deepcopy(row))
        with self.assertRaisesRegex(ValueError,'prop changed'):
            check(dict(row,owner='A'))
        with self.assertRaisesRegex(ValueError,'other hand changed'):
            check(dict(row,hands=[*hands[:3],dict(hands[3],bend=28)]))


if __name__ == '__main__':
    unittest.main()
