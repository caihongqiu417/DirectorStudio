"""Small analytic checks independent of the recorded takes."""
import unittest
from probe import depths,clipped,sphere_gap,catalog,np
from shots import ranges


class Surface(unittest.TestCase):
    def test_interior_not_vertices(self):
        h=np.array([.24,.22,.33])
        triangle=np.array([[-.6,.17,-.6],[.6,.17,-.6],[0,.17,.8]])
        self.assertTrue(np.all(np.any(np.abs(triangle)>h,axis=1)))
        d=depths(triangle[None],h)[0]
        self.assertAlmostEqual(d,.05)
        q=clipped(triangle,h-d+1.e-11)
        self.assertAlmostEqual(min(h-np.abs(q)),d)
        self.assertAlmostEqual(q[1],.17)

    def test_box_edge_maximum(self):
        # Every triangle point is on y+z=1.96. The optimum is inside its edges.
        triangle=np.array([[-.4,.8,1.16],[.4,.8,1.16],[0,1.16,.8]])
        h=np.ones(3)
        d=depths(triangle[None],h)[0]
        self.assertAlmostEqual(d,.02)
        np.testing.assert_allclose(clipped(triangle,h-d+1.e-11),[0,.98,.98],atol=1.e-8)
        triangle[:,1:]+=.03
        self.assertLess(depths(triangle[None],h)[0],0)

    def test_sphere_corner(self):
        anchors=np.array([[0,1.03,1.04],[1,1,1],[0,0,0]])
        np.testing.assert_allclose(sphere_gap(anchors,.04,np.ones(3)),[.01,-.04,-1.04])

    def test_loaded_apart_requires_both_ends(self):
        rows=[dict(time=t,sides=dict(shin=dict(impulseNs=f,ratio=.5,gapMM=g)))
              for t,f,g in [(0,0,.2),(.125,.6,.1),(.25,.2,-.01),(.375,.1,.2)]]
        obs=catalog(rows)['shin']
        self.assertEqual(obs['loadedApart'],[.125])
        self.assertAlmostEqual(obs['offNs'],.6)
        self.assertEqual(ranges([1.,1.125,1.375],8),[[1.,1.125,2],[1.375,1.375,1]])


if __name__=='__main__':unittest.main()
