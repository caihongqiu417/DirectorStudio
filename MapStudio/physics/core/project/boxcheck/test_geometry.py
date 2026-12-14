"""Analytic checks for the surface audit. Run without a project or player."""
import unittest

import numpy as np

from geometry import CORNERS, fit_box, inset_depth, measure_local, raw_intersections, signed


def box_faces():
    triangles = []
    for axis in range(3):
        for s in (-1, 1):
            a, b, c, d = np.flatnonzero(CORNERS[:, axis] == s)
            triangles.extend(((a, b, c), (c, b, d)))
    return np.array(triangles)


class GeometryTests(unittest.TestCase):
    def setUp(self):
        self.half = np.ones(3)
        self.faces = box_faces()
        self.box = CORNERS[self.faces]

    def sample(self, tri):
        t = np.array([tri], dtype=float)
        values, pts, _ = measure_local(t, self.half, np.array([0]))
        self.assertAlmostEqual(values[0], signed(pts, self.half)[0])
        return values[0], pts[0]

    def test_triangle_interior_inside_with_all_vertices_outside(self):
        tri = np.array([[2., 0, 0], [0, 2., 0], [-2., -2., 0]])
        self.assertGreater(signed(tri, self.half).min(), 0.)
        distance, point = self.sample(tri)
        self.assertAlmostEqual(distance, -1.)
        np.testing.assert_allclose(point, 0., atol=1.e-12)
        self.assertAlmostEqual(inset_depth(tri, self.box), 1., places=8)
        self.assertTrue(raw_intersections(tri[None], self.box))

    def test_edge_to_face_gap(self):
        d, point = self.sample([[2, -3, 0], [2, 3, 0], [4, 0, 1]])
        self.assertAlmostEqual(d, 1.)
        self.assertAlmostEqual(point[0], 2.)

    def test_corner_to_face_gap(self):
        tri = [[2.3, .5, .5], [.5, 2.3, .5], [.5, .5, 2.3]]
        d, point = self.sample(tri)
        self.assertAlmostEqual(d, np.sqrt(.03))
        np.testing.assert_allclose(point, [1.1]*3)

    def test_edge_interior_deepest(self):
        d, point = self.sample([[.4, 1.2, 0], [1.2, .4, 0], [2, 2, 0]])
        self.assertAlmostEqual(d, -.2)
        np.testing.assert_allclose(point, [.8, .8, 0])

    def test_rotated_cube_with_equal_sides_and_bad_input(self):
        angle = .473
        s, c = np.sin(angle), np.cos(angle)
        points = CORNERS @ np.array([[c, 0, -s], [0, 1, 0], [s, 0, c]]) + [2., 3., 9.]
        centre, _, half, err = fit_box(points, self.faces[::-1], [2.]*3)
        np.testing.assert_allclose(centre, [2., 3., 9.])
        np.testing.assert_allclose(half, 1.)
        self.assertLess(err, 1.e-12)
        broken = self.faces.copy()
        broken[0] = broken[1]
        with self.assertRaises(ValueError):
            fit_box(points, broken, [2.]*3)
        points[0, 2] += .01
        with self.assertRaises(ValueError):
            fit_box(points, self.faces, [2.]*3)

    def test_pruning_preserves_signed_minima(self):
        rng = np.random.default_rng(117)
        groups = np.repeat(np.arange(12), 7)
        tri = rng.uniform(-1.4, 1.4, (len(groups), 3, 3)) + groups[:, None, None]*.28
        values, _, _ = measure_local(tri, self.half, groups)
        singles = np.array([self.sample(t)[0] for t in tri])
        np.testing.assert_allclose(values.reshape(-1, 7).min(1), singles.reshape(-1, 7).min(1))


if __name__ == '__main__':
    unittest.main()
