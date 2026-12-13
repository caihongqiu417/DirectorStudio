"""Rigid, mirrored, bending and underspecified surface fixtures, in metres."""
import unittest
from fit import chunks, oriented, Rotation, np


class PatchTest(unittest.TestCase):
    def setUp(self):
        grid=np.mgrid[-.03:.03:8j,-.04:.04:7j,-.005:.005:3j]
        self.rest=grid.reshape(3,-1).T
        self.rot=Rotation.from_rotvec(np.arange(12)[:,None]*[.35,-.13,.05]).as_matrix()
        self.t=np.arange(12)[:,None]*[.01,.02,-.1]
        self.points=self.rest@self.rot.transpose(0,2,1)+self.t[:,None,:]

    def test_spatial_partition(self):
        groups=chunks(self.rest,7)
        self.assertEqual(len(groups),7)
        self.assertEqual(sorted(np.concatenate(groups)),list(range(len(self.rest))))

    def test_rotated_and_reflected(self):
        for x in (-1,1):
            cloud=self.points*np.array([x,1,1])
            patch=oriented(cloud,.012)
            self.assertLess(patch['error'],1e-10)
            self.assertLessEqual(patch['cover'],.012)
            q=np.array(patch['rotation'])
            self.assertTrue(np.all(np.sum(q[1:]*q[:-1],axis=1)>0))
            points=np.array(patch['sites'])@Rotation.from_quat(q).as_matrix().transpose(0,2,1)
            points+=np.array(patch['position'])[:,None,:]
            for i,vertices in enumerate(points):
                nearest=np.linalg.norm(vertices[:,None,:]-cloud[i],axis=-1).min(axis=1)
                self.assertLess(nearest.max(),1e-10)

    def test_deformation_and_degeneracy(self):
        self.points[3,0,1]+=.015
        patch=oriented(self.points,.012)
        self.assertGreater(patch['error'],.001)
        with self.assertRaises(ValueError):
            oriented(np.zeros((2,9,3)),.02)


if __name__=='__main__':unittest.main()
