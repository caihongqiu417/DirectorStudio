import os
for name in ('OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS'):
    os.environ[name] = '1'
import unittest
from itertools import product
import numpy as np
from types import SimpleNamespace
from bounds import half_extents, check_box


def cuboid(half):
    corners = np.array(list(product((-1, 1), repeat=3)))
    xyz = corners * half
    triangles = []
    for k in range(3):
        for sign in (-1, 1):
            a,b,c,d = np.flatnonzero(corners[:, k] == sign)
            for ids in ([a,b,c],[b,d,c]):
                x,y,z = xyz[ids]
                if np.cross(y-x,z-x)[k]*sign < 0:
                    ids.reverse()
                triangles.append(ids)
    return xyz, np.asarray(triangles)


class Bounds(unittest.TestCase):
    def setUp(self):
        self.size = np.array([.48,.44,.66])
        self.half = np.float32(self.size/2).astype(float)
        self.p,self.f = cuboid(self.half)

    def test_geometry_and_duplicated_seams(self):
        np.testing.assert_array_equal(half_extents(self.p,self.f,self.size),self.half)
        seam = self.p[self.f].reshape(-1,3)
        index = np.arange(len(seam)).reshape(-1,3)
        np.testing.assert_array_equal(half_extents(seam,index,self.size),self.half)

    def test_no_nominal_snap(self):
        z = .33000000217753755
        actual = half_extents(self.p,self.f,self.size)[2]
        self.assertTrue(self.size[2]*.5 < z < actual)
        self.assertAlmostEqual((actual-.33)*1.e9,13.11302185,places=7)
        with self.assertRaises(ValueError):
            half_extents(self.p,self.f,self.size+[0.,0.,1.e-6])

    def test_vertex_between_planes(self):
        # Synthetic near-contact vertex. The previous solid test reports
        # a positive gap but the encoded visible triangles are crossed.
        from inspect_box import measure_local, raw_intersections
        z = (self.half[2]+self.size[2]/2)/2
        tri = np.array([[[.01,.08,z],[.02,.08,z+.000075],[.01,.09,z+.000100]]])
        groups = np.array([0], dtype=int)
        def spans(extent):
            gaps,_,top = measure_local(tri, extent, groups)
            return set(np.flatnonzero((gaps<0) & (top>0)).tolist())
        pairs = {v[0] for v in raw_intersections(tri, self.p[self.f])}
        self.assertEqual(pairs, {0})
        self.assertEqual(spans(self.size/2), set())
        self.assertEqual(spans(half_extents(self.p,self.f,self.size)), pairs)

    def test_nonbox(self):
        bad = self.p.copy()
        bad[0,0] += .000001
        for points in (bad, self.p+.000001, self.p[:,[0,2,1]], self.p*np.nan):
            with self.assertRaises(ValueError):
                half_extents(points,self.f,self.size)

    def test_winding_hole_and_bad_seam(self):
        flip = self.f.copy()
        flip[0] = flip[0][::-1]
        duplicate = self.f.copy()
        duplicate[1] = duplicate[0]
        for faces in (flip,duplicate,self.f[:-1],np.zeros((12,3),int)):
            with self.assertRaises(ValueError):
                half_extents(self.p,faces,self.size)

    def test_node_transform(self):
        node = dict(mesh=0)
        box = SimpleNamespace(vertices=self.p,faces=self.f,primitive={},
                              doc=dict(nodes=[node],meshes=[{'primitives':[{}]}]))
        np.testing.assert_array_equal(check_box(box,self.size),self.half)
        node['scale'] = [1,1,2]
        with self.assertRaises(ValueError):
            check_box(box,self.size)

    def test_extra_mesh_and_primitive(self):
        single = {'primitives':[{}]}
        for meshes in ([single,single], [{'primitives':[{},{}]}]):
            with self.subTest(meshes=meshes):
                box = SimpleNamespace(vertices=self.p,faces=self.f,primitive={},
                                      doc=dict(nodes=[dict(mesh=0)],meshes=meshes))
                with self.assertRaisesRegex(ValueError, '单网格和单个图元'):
                    check_box(box,self.size)


if __name__ == '__main__':
    unittest.main()
