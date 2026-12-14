"""No Player or author files are required for these tests."""
from copy import deepcopy
from hashlib import sha256
import json
import unittest
from scan import layout
from compare import intervention
from report import angle,orientation,check_flags
from witness import cut,np


def before():
    cue={'giver':'B','giverHand':'Left','receiver':'A','receiverHand':'Right',
         'frame':3,'carryStart':1,'carryEnd':-1,'missOnPurpose':False}
    return dict(handoffs=[cue],duration=7)


def change(doc,stamp,ticks):
    result=deepcopy(doc)
    track=dict(schema='cine/exchange@1',source=stamp['copy'],states=stamp['files']['states.json'],
               world=stamp['files']['world.json'],keys=[dict(tick=t) for t in ticks])
    text=json.dumps(track)
    result['handoffs'][0]['holdTrack']='EX1.'+sha256(text.encode()).hexdigest()+'.'+text
    return result


class ExchangeAudit(unittest.TestCase):
    def test_swapped_left_right_and_miss(self):
        doc=before()
        self.assertEqual(layout(doc)[2],dict(receiver=2,giver=1))
        doc['handoffs'][0]['missOnPurpose']=True
        with self.assertRaisesRegex(ValueError,'Intentional miss'):layout(doc)

    def test_wrong_project_and_forbidden_keys(self):
        doc=before()
        stamp=dict(copy='original',files={'states.json':'a','world.json':'b'})
        after=change(doc,stamp,[2,4,5])
        intervention(stamp,doc,after)
        with self.assertRaises(ValueError):intervention(dict(stamp,copy='other'),doc,after)
        for bad in [[0],[3],[2,2],[4,2],[7]]:
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                intervention(stamp,doc,change(doc,stamp,bad))
        other=deepcopy(after)
        other['title']='other'
        with self.assertRaises(ValueError):intervention(stamp,doc,other)
        after['handoffs'][0]['holdTrack']+=' '
        with self.assertRaises(ValueError):intervention(stamp,doc,after)

    def test_rotation_sign(self):
        a=orientation(dict(x=0,y=0,z=0,w=1))
        b=orientation(dict(x=0,y=0,z=0,w=-1))
        self.assertAlmostEqual(angle(a,b),0.)
        self.assertAlmostEqual(angle(a,orientation(dict(x=0,y=1,z=0,w=1))),90.)

    def test_between_not_counted_as_frame(self):
        flag=dict(a=0,b=3,i=2,j=7,left='cloth',right='skin',start=0,end=0,between=1,t=.75)
        rows=[dict(tick=0,flags=[]),dict(tick=1,flags=[flag])]
        frames,swept=check_flags(rows)
        self.assertEqual(frames,[{},{}])
        self.assertEqual(swept[0]['0-3']['example']['at'],.75)
        flag.update(start=1,end=-1,between=0)
        frames,swept=check_flags(rows)
        self.assertEqual(frames[0]['0-3']['cross'],1)
        self.assertEqual(frames[1]['0-3']['uncertain'],1)
        self.assertEqual(swept,[{}])

    def test_independent_intersection(self):
        base=np.array([[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]])
        blade=np.array([[.2,.3,-.5],[.2,.3,.5],[.2,1.,.3]])
        np.testing.assert_allclose(cut(blade,base),[.2,.3,0.])
        self.assertIsNone(cut(blade+[0,0,2],base))
        self.assertIsNone(cut(base,base))


if __name__=='__main__':unittest.main()
