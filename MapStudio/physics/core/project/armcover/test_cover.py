"""Check region boundaries, joint seams and classification of changes."""
from copy import deepcopy
import unittest
from summary import subset,scope,compare,summarize


def sample():
    pairs=[]
    for a in range(4):
        for b in range(a+1,15):
            pairs.append(dict(a=a,b=b,mm=31. if b>=9 else 42.,exact=b<9,
                crossed=0,unresolved=0,contacts=[],left='sleeve',right='body'))
    return dict(tick=21,counts=[1]*15,pairs=pairs)


class Coverage(unittest.TestCase):
    def test_regions_and_seams(self):
        self.assertEqual(scope(0,4),'wristJoin')
        self.assertEqual(scope(3,14),'elbowJoin')
        self.assertEqual(scope(3,9),'partnerBody')
        self.assertEqual(scope(3,10),'ownBody')
        self.assertEqual(scope(1,7),'partnerHand')
        self.assertEqual(scope(3,6),'ownOtherHand')
        self.assertEqual(scope(1,8),'prop')

    def test_clipped(self):
        measures,_=subset([sample()],30)
        self.assertEqual(sum(v['comparisons'] for v in measures.values()),50)
        self.assertIsNone(measures['ownBody']['closest'])
        self.assertAlmostEqual(measures['ownBody']['lowerBoundMm'],29.999)
        self.assertAlmostEqual(measures['prop']['closest']['mm'],42.)

    def test_incomplete(self):
        row=sample()
        row['pairs'].pop()
        with self.assertRaisesRegex(ValueError,'Missing channel'):subset([row],30.)

    def test_increase(self):
        trial=dict(actors=['first','other'],model=[1],samples=[sample()])
        old=deepcopy(trial)
        item=trial['samples'][0]['pairs'][0]
        item.update(mm=0.,crossed=1,contacts=[dict(left='a',right='b',count=1)])
        self.assertEqual(compare(old,trial)[0]['kind'],'ownOtherForearm')
        self.assertFalse(compare(trial,old))

    def test_rim_worsens_while_total_drops(self):
        old=dict(actors=['one','two'],model=[1],samples=[sample()])
        trial=deepcopy(old)
        for raw,rim,glove in ((old,6,4),(trial,7,1)):
            item=next(p for p in raw['samples'][0]['pairs'] if (p['a'],p['b'])==(0,4))
            item.update(mm=0.,crossed=rim+glove,contacts=[
                dict(left='rim',right='glove',count=rim),dict(left='glove',right='glove',count=glove)])
        inc,=compare(old,trial)
        self.assertEqual(inc['kind'],'wristJoin')
        self.assertEqual(inc['added'],[dict(left='rim',right='glove',count=1)])

    def test_bad_frame_or_anchor(self):
        raw=dict(caps=dict(first=20,last=21),samples=[sample()])
        with self.assertRaisesRegex(ValueError,'Missing frame'):summarize(raw)
        raw['caps']['first']=21
        raw.update(jointMM=0,jointDeg=0,markMM=.002)
        with self.assertRaisesRegex(ValueError,'Unbound capture'):summarize(raw)


if __name__=='__main__':unittest.main()
