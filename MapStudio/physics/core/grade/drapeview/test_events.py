"""Check representative classifications and decoded movies outside a browser."""
import unittest
from copy import deepcopy
from evidence import Path,sys,read,recount
from navigation import manifest

class Events(unittest.TestCase):
    def test_interval_is_not_its_left_endpoint(self):
        pair=dict(start=1,end=0,between=-1)
        raw=[dict(tick=1,checks=1,rows=[pair])]
        report=dict(rows=[{},dict(checks=1,flags=1,example=pair)])
        first,second=recount(raw,report)
        self.assertEqual((first['cross'],first['pending']),(1,0))
        self.assertEqual((second['cross'],second['pending']),(0,1))
        report['rows'][1]['flags']=0
        with self.assertRaises(ValueError):recount(raw,report)

    def test_actual_decodes(self):
        if not paths:self.skipTest('pass grade and view directories for the real capture')
        root,out=paths
        data=manifest(root,out)
        self.assertEqual(read(out/'navigation.json'),data)
        for clip in data['clips']:
            event=read(out/clip['events']['file'])
            self.assertEqual([m['key']for m in event['versions']],['original','moved','skin'])
            for v in event['versions']:
                self.assertEqual(len(v['rows']),124)
                self.assertEqual(v['unresolved'],sum(r['unsure']+r['pending']for r in v['rows']))
                if v['settled']is not None:
                    f=v['settled']
                    self.assertGreater(v['rows'][f-1]['swingMm'],10)
                    self.assertTrue(all(r['swingMm']<=10 for r in v['rows'][f:]))
            a,b,c=event['versions']
            self.assertEqual(c['flags'],0)
            self.assertEqual(c['delta'],b['delta'])
            self.assertGreater(c['nearest']['mm'],5)
            self.assertIsNone(c['firstMesh'])
            self.assertIsNotNone(c['firstProxy'])
        self.assertEqual(data['clips'][1]['variants'][1]['pending'],[dict(tick=33,interval=6,exact=0)])

paths=None
if __name__=='__main__':
    if len(sys.argv)==3:
        paths=[Path(v).resolve(strict=True)for v in sys.argv[1:]]
        sys.argv=sys.argv[:1]
    unittest.main()
