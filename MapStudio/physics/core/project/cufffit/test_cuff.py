"""Generic tests on analytic surfaces. No DirectorStudio assets required."""
from types import SimpleNamespace
import unittest
import numpy as np
from scipy.spatial.transform import Rotation
from probe import Probe, table, added
from search import pose, options
from validate import CHANGE, OFFSET, forecast, identify
from native_cuff import checked_axis
from identities import exact_pairs


class Cuff(unittest.TestCase):
    def setUp(self):
        # The moving triangle sweeps through the static one close to a wrist edge.
        self.v = np.array([[[1.0,.04,-.3],[1.,.04,.3],[1.25,.04,.3]],
                           [[.75,-.5,0],[1.25,-.5,0],[1.,.02,0]]],float)
        self.axis = np.array([0.,0.,1.])
        self.labels = (np.array(['cloth']),np.array(['lining']))
        self.d = np.zeros_like(self.v)
        self.d[0] = self.v[0]

    def test_envelope_keeps_approaching_faces(self):
        p = Probe(self.v,1,self.labels,self.axis,self.d,np.zeros(2),5.)
        for degree in np.arange(-5.,5.01,.125):
            d = Rotation.from_rotvec(np.radians(degree)*self.axis).as_matrix()-np.eye(3)
            direct = table(self.v+self.d@d.T,1,self.labels)
            self.assertEqual(direct,p.scan(degree))
        self.assertEqual(p.scan(0.),{})
        self.assertEqual(p.scan(-5.),{'cloth|lining':1})
        self.assertEqual(exact_pairs(p,-5.),{(0,0)})
        with self.assertRaisesRegex(ValueError,'outside tested envelope'):
            p.scan(-5.001)

    def test_mirror_rotates_about_transformed_axis(self):
        c = SimpleNamespace(b=np.zeros((1,3)),c=self.axis.reshape(1,3))
        check = forecast(self.v,1,self.labels,c,0,-5.,self.d,set(),set())
        self.assertTrue(check['reflectedExact'])
        self.assertEqual(check['newFacePairsVs3'],[(0,0)])
        p = Probe(self.v@CHANGE.T+OFFSET,1,self.labels,self.axis@CHANGE.T,
                  self.d@CHANGE.T,np.zeros(2),5.)
        self.assertEqual(p.scan(5.),check['estimate'])
        self.assertNotEqual(p.scan(-5.),check['estimate'])

    def test_coplanar_is_not_a_strict_crossing(self):
        v = np.stack((self.v[1],self.v[1]))
        self.assertEqual(identify(v,1,self.labels),({},set()))

    def test_materials_cannot_cancel_each_other(self):
        self.assertEqual(added({'a':10,'b':5},{'a':12,'b':2}),3)
        row = dict(ex2={'a':1},ex3={'a':3},estimates=[{'a':3}]*11)
        row['estimates'][6] = {'a':1}
        with self.assertRaisesRegex(ValueError,'no stable rotations'):
            options(row,np.arange(-5,6)*.1,2,3)

    def test_preserve_world_positions_and_wrist(self):
        m = SimpleNamespace(a=np.array([[0.,0.,0.]]),b=np.array([[0.,2.,0.]]),
                            c=np.array([[3.,2.,0.]]),upper=Rotation.identity(1),
                            lower=Rotation.identity(1),wrist=Rotation.identity(1))
        q = pose(m,np.array([[.3,-.5]]))
        np.testing.assert_allclose(q.upper.apply(m.b-m.a),m.b-m.a,atol=1e-10)
        np.testing.assert_allclose(q.lower.apply(m.c-m.b),m.c-m.b,atol=1e-10)
        np.testing.assert_array_equal(q.wrist.as_quat(),m.wrist.as_quat())
        np.testing.assert_array_equal(q.c,m.c)
        np.testing.assert_allclose(np.degrees(q.upper.as_rotvec()),[[0,.3,0]],atol=1e-10)
        np.testing.assert_allclose(np.degrees(q.lower.as_rotvec()),[[-.5,0,0]],atol=1e-10)

    def test_track_sign_and_wrong_axis(self):
        origin,tip = dict(x=0.,y=.5,z=0.),dict(x=0.,y=.5,z=1.)
        before = dict(x=0.,y=0.,z=0.,w=1.)
        angle = np.radians(.45)
        # +Z in numeric Unity space is a negative Z roll in the SDK.
        after = dict(before,z=-np.sin(angle*.5),w=np.cos(angle*.5))
        self.assertLess(checked_axis(origin,tip,before,after,angle),1.e-9)
        with self.assertRaisesRegex(ValueError,'wrong applied rotation'):
            checked_axis(origin,tip,before,after,-angle)
        with self.assertRaisesRegex(ValueError,'zero rotation'):
            checked_axis(origin,tip,before,after,0.)
        with self.assertRaisesRegex(ValueError,'oversized increment'):
            checked_axis(origin,tip,before,after,np.radians(1.1))


if __name__=='__main__':
    unittest.main()
