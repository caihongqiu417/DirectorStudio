"""Analytic and data-driven tests for recoupling evidence."""
import unittest
from types import SimpleNamespace

import numpy as np
from pathlib import Path
from compare import audit, periods

from anchors import nearest_point, anchor_end, event_summary


class ContactTests(unittest.TestCase):
    def test_incomplete_and_inconsistent_samples_rejected(self):
        with self.assertRaisesRegex(ValueError,'快速'):
            audit(Path('.'),{'quick':True},[],[])
        report=dict(quick=False,hz=192,fps=24,frames=dict(samples=1),sampled=dict(samples=1))
        with self.assertRaisesRegex(ValueError,'漏帧'):
            audit(Path('.'),report,[],[])
        first=dict(timeFrame=0,endpoint=True,differentFaces=0,bones={'RightShin':-1.},
                   gapMM=-1.,impulse={'RightShin':.5})
        with self.assertRaisesRegex(ValueError,'冲量'):
            audit(Path('.'),report,[first],[])

    def test_discontinuous_load_intervals(self):
        self.assertEqual(periods([4.,4.125,4.5],.125),[[4.,4.125],[4.5,4.5]])

    def test_surface_projection(self):
        triangles=np.array([[[0.,0,0],[.3,0,0],[0,.3,0]],[[1.,0,1],[2,0,1],[1,1,1]]])
        i,d,p=nearest_point([.1,.1,.002],triangles)
        self.assertEqual(i,0)
        self.assertAlmostEqual(d,2.)
        np.testing.assert_allclose(p,[.1,.1,0.])

    def test_edge_and_degenerate(self):
        triangles=np.array([[[0.,0,0],[1.,0,0],[0,1,0]],[[.1,0,0]]*3])
        i,d,p=nearest_point([.6,.6,0.],triangles)
        self.assertEqual(i,0)
        self.assertAlmostEqual(d,np.sqrt(.02)*1000)
        np.testing.assert_allclose(p,[.5,.5,0.])

    def test_rotating_anchor_and_adjacent_bone(self):
        skin=SimpleNamespace(faces=np.arange(9).reshape(3,3),
                             by_group={b:[i] for i,b in enumerate(['LeftFoot','LeftShin','LeftThigh'])})
        pose=dict(position=[1.,1.,1.],rotation=[0.,0.,np.sqrt(.5),np.sqrt(.5)])
        q=np.array([[0.,0.,0.],[.3,0,0],[0.,.3,0]])
        tri=np.concatenate([q+[1.,2.,h] for h in (1.004,1.001,1.1)])
        gaps=dict(LeftFoot=4.,LeftShin=1.,LeftThigh=100.)
        hit=anchor_end(skin,tri,pose,[1.,0.,0.],'LeftFoot',gaps)
        self.assertAlmostEqual(hit['directMM'],4.)
        self.assertAlmostEqual(hit['distanceMM'],1.)
        self.assertEqual(hit['nearbyBone'],'LeftShin')

    def test_several_contact_points_one_step(self):
        a=dict(joint='LeftShin',impulse=2.,timeFrame=3.125,start={'directMM':8,'proxyBoneGapMM':1.},
               end={'directMM':2,'proxyBoneGapMM':2.},
               smallerDistanceMM=2.,smallerSignedGapMM=1.)
        b=dict(a,impulse=1.,smallerDistanceMM=8.)
        r=event_summary([a,b])
        self.assertEqual(r['proxySteps'],1)
        self.assertEqual(r['separatedSteps'],1)
        self.assertEqual(r['directSeparatedSteps'],1)
        self.assertAlmostEqual(r['directSeparations'][0]['impulse'],3.)
        a['smallerSignedGapMM']=-2.
        self.assertEqual(event_summary([a])['separatedSteps'],0)
        self.assertEqual(event_summary([a])['directSeparatedSteps'],1)
        self.assertAlmostEqual(r['weightedAnchorMM'],4.)
        self.assertAlmostEqual(r['within']['5']['fraction'],2/3)
        self.assertEqual(event_summary([])['points'],0)


if __name__=='__main__':
    unittest.main()
