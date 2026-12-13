"""Small independent geometry controls for reflection, units and clipping."""
import unittest
import numpy as np
from project_contact import contact_branch,directions,smooth


def all_pairs(a,b,bound):
    yield np.repeat(np.arange(len(a)),len(b)),np.tile(np.arange(len(b)),len(a))


class ProjectionTests(unittest.TestCase):
    def setUp(self):
        self.floor = np.array([[[-20.,0.,-20.],[20.,0.,-20.],[0.,0.,20.]]])*.001
        self.prop = np.array([[[-1.,-.5,-1.],[1.,1.,-1.],[0.,1.,1.]]])*.001

    def branch(self,a,b,radius=.002):
        return contact_branch([a],b,all_pairs,directions(16),radius,.000035)

    def test_translation_and_reflection(self):
        for axis in (1.,-1.):
            delta = np.array([8.,-2.,1.])
            m = [1.,axis,1.]
            shift,_ = self.branch(self.floor*m+delta,self.prop*m+delta)
            self.assertAlmostEqual(shift[1]*axis,.000535,places=7)
            self.assertTrue(np.allclose(shift[[0,2]],0))

    def test_radius_rejection_and_empty_space(self):
        x,_ = self.branch(self.floor,self.prop,.0003)
        self.assertIsNone(x)
        x,_ = self.branch(self.floor,self.prop+np.array([.1,.1,.1]))
        self.assertFalse(x.any())

    def test_coplanar_and_smoothing(self):
        flat = self.prop.copy()
        flat[:,:,1] = 0
        shift,_ = self.branch(self.floor,flat)
        self.assertAlmostEqual(abs(shift[1]),.000035,places=7)
        rows = [(None,None),(np.zeros(3),None),self.branch(self.floor,self.prop),
                (np.zeros(3),None),(None,None)]
        result = smooth(rows,24,.085,.002,.000035)
        self.assertFalse(result[[0,4]].any())
        self.assertGreater(result[2,1],.0005)
        self.assertTrue(0<result[1,1]<result[2,1])
        self.assertAlmostEqual(result[1,1],result[3,1],places=8)


if __name__=="__main__":
    unittest.main()
