"""Geometry cases with analytic heights and rejection of mixed traces."""
import unittest
from run import ground_gap,verify_record,np
from review import Surface


class BedCheck(unittest.TestCase):
    faces=np.array([[0,1,2],[2,3,0]])
    base=np.array([[-.5,.4,-.5],[.5,.4,-.5],[.5,.4,.5],[-.5,.4,.5]])

    def test_only_edges_overlap(self):
        # None of the eight corners projects inside the other patch.
        raised=np.array([[-2.,.1,-.2],[2.,.1,-.2],[2.,.6,0],[-2.,.6,0]])
        surface=Surface({'slope':raised[self.faces]})
        peak=ground_gap(surface,self.base,self.faces)
        self.assertTrue(peak['clipped'])
        self.assertAlmostEqual(peak['gapMM'],-200.)
        self.assertAlmostEqual(peak['point'][2],0.)

    def test_stacked_surfaces(self):
        ground=Surface({'low':(self.base-[0,.2,0])[self.faces],
                        'near':(self.base-[0,.04,0])[self.faces]})
        hit=ground_gap(ground,self.base,self.faces)
        self.assertEqual(hit['bed'],'near')
        self.assertAlmostEqual(hit['gapMM'],40.)
        self.assertIsNone(ground_gap(ground,self.base+[2,0,0],self.faces))

    def test_proof_binding(self):
        row=dict(token='a',proof='b',hits='c',steps='d',response='e')
        data=dict(source='a',hits='c',steps='d',response='e')
        verify_record(row,data,'b')
        for k in row:
            with self.subTest(k=k),self.assertRaisesRegex(Exception,'清单与独立子步不符'):
                verify_record(dict(row,**{k:'swapped'}),data,'b')
        data.pop('response')
        with self.assertRaisesRegex(Exception,'清单与独立子步不符'):
            verify_record(row,data,'b')
        row.pop('response')
        verify_record(row,data,'b')


if __name__=='__main__':
    unittest.main()
