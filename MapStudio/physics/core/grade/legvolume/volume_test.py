from unittest import TestCase, main
from itertools import product
from volume import convex, intersect, union, cc, np


def box(x=0., y=0., z=0.):
    return convex(np.asarray(list(product([0.,10.],repeat=3)))+[x,y,z])


class TestVolume(TestCase):
    def test_shared_knee(self):
        a,b=box(),box(5)
        v=union({'thigh':a,'shin':b})
        self.assertAlmostEqual(v['cuts']['thigh+shin'],.5)
        self.assertAlmostEqual(v['cc'],1.5)

    def test_crossed_legs(self):
        a=box()
        self.assertAlmostEqual(union({k:a for k in 'abcd'})['cc'],1.)
        self.assertAlmostEqual(union(dict(a=a,b=box(5),c=box(0,5),d=box(5,5)))['cc'],2.25)

    def test_touch_or_separation(self):
        a=box()
        for dx in [10.,12.]:
            self.assertEqual(cc(intersect(a,box(dx))),0.)
        self.assertEqual(cc(intersect(a,None)),0.)

    def test_edge_plane_intersection_without_inside_vertices(self):
        a=convex(np.asarray(list(product([-20.,20.],[-3.,3.],[-5.,5.]))))
        b=convex(np.asarray(list(product([-2.,2.],[-16.,16.],[-20.,20.]))))
        self.assertAlmostEqual(cc(intersect(a,b)),.24)
        self.assertAlmostEqual(cc(intersect(b,a)),.24)


if __name__=='__main__':
    main()
