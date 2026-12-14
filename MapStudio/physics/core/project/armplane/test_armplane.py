import copy
from types import SimpleNamespace
import unittest
from fit import np, Rotation, displacement, pose, angle, unit, solve, theory
from check import check_model, validate
from native import signed_twist, temporal_twist


def example():
    # Shoulder-wrist axis +Z, elbow offset +X, desired forearm in -Y,+Z.
    n = 5
    def points(x,y,z):
        return np.repeat([[float(x),float(y),float(z)]],n,axis=0)
    a,b,c = points(0,0,0),points(1,0,1),points(0,0,2)
    return SimpleNamespace(a=a,b=b,c=c,axis=unit(c-a),pole=points(1,0,0),
                           r=np.full(n,np.sqrt(2.)),s=np.full(n,np.sqrt(2.)),
                           upper=Rotation.identity(n),lower=Rotation.identity(n),
                           wrist=Rotation.identity(n),finger=points(0,-1,1))


class Tests(unittest.TestCase):
    def test_positive_cross_and_fixed_points(self):
        m = example()
        p = np.full(len(m.a),np.pi/2)
        b = pose(m,p)[0]
        np.testing.assert_allclose(b[2],[0,1,1],atol=1e-10)
        np.testing.assert_allclose(pose(m,-p)[0][2],[0,-1,1],atol=1e-10)
        self.assertLess(max(check_model(m,p).values()),1e-10)

    def test_optimum(self):
        m = example()
        a,gap = theory(m)
        np.testing.assert_allclose(a,np.pi/2)
        np.testing.assert_allclose(gap,0.,atol=2e-6)
        np.testing.assert_allclose(angle(m.c-m.b-displacement(m,a),m.finger),gap)

    def test_no_impulse_no_edits(self):
        m = example()
        np.testing.assert_array_equal(solve(m,24),np.zeros(len(m.a)))

    def test_swing_and_axial_rotation(self):
        m = example()
        elbow,upper,lower = pose(m,np.full(len(m.a),np.pi/2))
        old,new = m.b-m.a,elbow-m.a
        np.testing.assert_allclose(signed_twist(m.upper,upper,old,new),0.,atol=1e-10)
        extra = Rotation.from_rotvec(unit(new)*np.radians(-25.))
        np.testing.assert_allclose(signed_twist(m.upper,extra*upper,old,new),-25.,atol=1e-10)
        turns = Rotation.from_rotvec(unit(new)*np.radians(np.arange(len(new))[:,None]*12.))
        np.testing.assert_allclose(temporal_twist(turns*upper,new),12.,atol=1e-10)

    def test_bad_records(self):
        good = dict(copy='package',frames=[dict(tick=t,radians=0.) for t in range(4)])
        validate(good,'package',4)
        for key,value in [('radians',float('nan')),('radians',15.),('tick',8)]:
            bad = copy.deepcopy(good)
            bad['frames'][2][key] = value
            with self.assertRaises(ValueError):
                validate(bad,'package',4)
        with self.assertRaises(ValueError):
            validate(good,'other',4)


if __name__=='__main__':
    unittest.main()
