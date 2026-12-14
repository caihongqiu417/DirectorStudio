"""Small deterministic surface tests, no project data or engine required."""
import unittest

import numpy as np

from check import exact, under, Surface, foot_row


def one_triangle(vertices, ground):
    points = np.array(vertices, dtype=float)
    triangles = np.array(ground, dtype=float)
    return exact(points, np.arange(3), np.array([7]), np.array([[0, 1, 2]]),
                 triangles, under(points, triangles))


class SurfaceTest(unittest.TestCase):
    def test_road_edge_between_vertices(self):
        # The whole shoe lies above the lower floor. Its long side crosses
        # a narrow raised seam whose endpoints are outside the shoe.
        shoe = [[-1, .001, 0], [1, .001, 0], [-1, .001, .2]]
        floor = [[[-5, 0, -5], [5, 0, -5], [0, 0, 5]],
                 [[0, .004, -1], [0, .004, 1], [.2, 0, 1]]]
        for triangles in [floor, [f[::-1] for f in floor]]:
            hit = one_triangle(shoe, triangles)
            self.assertAlmostEqual(hit['gapMM'], -3.)
            self.assertEqual((hit['kind'], hit['shoeFace'], hit['floorFace']), ('edge', 7, 1))

    def test_raised_ground_vertex_in_shoe(self):
        hit = one_triangle([[0, 1, 0], [2, 1, 0], [0, 1, 2]],
                           [[[.3, 1.004, .3], [.5, 0, .4], [.4, 0, .5]]])
        self.assertEqual(hit['kind'], 'floor')
        self.assertAlmostEqual(hit['gapMM'], -4.)

    def test_degenerate_projected_floor_and_missing_coverage(self):
        t = np.array([[[1., 0, 0], [0, 0, 0], [0, 1, 0]]])
        self.assertTrue(np.isinf(under(np.array([[.1, .2, 0]]), t)).all())
        self.assertIsNone(one_triangle([[0, 0, 0], [1, 0, 0], [0, 0, 1]],
                                       [[[1, 1, 1], [1, 1, 2], [2, 1, 1]]]))

    def test_support_same_vertex_even_when_minimum_moves(self):
        boot = (np.array([20, 21, 22]), np.array([5]), np.array([[0, 1, 2]]))
        pts = np.array([[0., .001, .1], [.1, .003, 0], [.1, .004, .1]])
        js = np.array([[0, .045, 0], [.2, .020, 0]])
        ground = np.array([[[-1., 0, -1], [2, 0, -1], [-1, 0, 2]]])
        surface = Surface({'base':ground-[0, .1, 0], 'top':ground})
        first = {}
        for tick in (0, 1):
            row = foot_row(tick, pts, boot, js, js, {'heel':45, 'toe':20}, surface, {'start':0}, first)
            self.assertEqual(row['floor'], 'top')
            self.assertEqual(row['bandVertices'], [20])
            self.assertAlmostEqual(row['maxDriftMM'], tick*5.)
            self.assertAlmostEqual(row['heel']['signedGapMM'], 0.)
            self.assertAlmostEqual(row['toe']['signedGapMM'], 0.)
            pts[0] += [.003, .005, .004]
        self.assertEqual(row['lowestVertex'], 21)


if __name__ == '__main__':
    unittest.main()
