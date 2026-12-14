"""Reject dropped material groups, swapped samples or inconsistent scans."""
from copy import deepcopy
from itertools import combinations
import unittest
from check import check


def fixture():
    parts=[dict(group=g,name=f'p{i}',count=1,digitFaces=[1,0,0,0,0,0])
           for i,g in enumerate([0,0,1,2,3,4])]
    hands=[dict(actor=a,hand=h) for a in ['a','b'] for h in ['Right','Left']]
    rows=[]
    for i,j in combinations(range(len(parts)),2):
        if parts[i]['group']==parts[j]['group']:continue
        rows.append(dict(a=i,b=j,i=0,j=0,mm=2.,strict=0,between=0,unknown=0,unsure=0))
    sample=dict(receipt=dict(copy='x',frame=1,fps=24),hands=hands,parts=parts,start=0,end=1,
                samples=[dict(tick=t,rows=deepcopy(rows)) for t in range(2)])
    distances={f'{i}-{j}':2. for i,j in combinations(range(5),2)}
    ref=dict(receipt=deepcopy(sample['receipt']),summary=dict(handOrder=[(h['actor'],h['hand']) for h in hands]),
             swept=[{}],rows=[dict(tick=t,distances=distances,hits={}) for t in range(2)])
    return sample,ref


class Coverage(unittest.TestCase):
    def test_full(self):
        a,b=fixture()
        self.assertEqual(check(a,b)['frameChecks'],28)

    def test_removed_material_with_equal_minimum(self):
        a,b=fixture()
        a['samples'][0]['rows'].pop(0)
        with self.assertRaisesRegex(ValueError,'Coverage gap'):check(a,b)

    def test_idles_not_exchangeable(self):
        a,b=fixture()
        a['hands'][1],a['hands'][2]=a['hands'][2],a['hands'][1]
        with self.assertRaisesRegex(ValueError,'hand order'):check(a,b)

    def test_wrong_receipt(self):
        a,b=fixture()
        b['receipt']['copy']='other'
        with self.assertRaisesRegex(ValueError,'capture'):check(a,b)

    def test_missing_between_frames_hit(self):
        a,b=fixture()
        b['swept'][0]['0-3']={'cross':1,'uncertain':0}
        with self.assertRaisesRegex(ValueError,'Sweep count mismatch'):check(a,b)


if __name__=='__main__':unittest.main()
