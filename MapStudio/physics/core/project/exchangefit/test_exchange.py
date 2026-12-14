"""Bound proof checks and negative cases for the two-arm transfer experiment."""
import copy
import unittest
from itertools import combinations
from review import Path, sys, read, sha, need, offsets, native_source
from samples import controls


def accept(result, plan, target_hash, cue):
    need(result['mode']=='native' and result['target']==target_hash, 'expected actual surfaces')
    need(not cue['missOnPurpose'] and result['source']['copy']==plan['copy'], 'wrong gesture')
    n=result['frames']
    offsets(plan,n,cue['frame'])
    need(n==len(result['rows'])==result['source']['duration'], 'partial replay')
    for i,row in enumerate(result['rows']):
        need(not row['count'] and not row['unresolved'] and row['tick']==i, 'unsafe interval')
        need(row['owner']==cue['giver' if i<cue['frame'] else 'receiver'], 'wrong owner')
        need([(m['a'],m['b']) for m in row['pairs']]==list(combinations(range(5),2)), 'missing pair')
        need(min(m['mm'] for m in row['pairs'])>0 and 0<row['holder']<=1.5, 'contact regression')
        need(max(row['wristErrorMm'])<.001 and max(row['wristRotationDeg'])<.001, 'replay drift')
    need(max(result['poseErrors'].values())<.001, 'pose mismatch')
    for role in ['giver','receiver']:
        cap=result['angles'][role]
        need(cap['mirrorMM']['value']<1e-6 and cap['mirrorDeg']['value']<.001,'reflection')


class Verified(unittest.TestCase):
    def load(self,k):
        root, fit, native, mirror, host = DATA
        doc, cue, *_ = controls(root,k)
        target=fit/(k+'.target.json')
        plan=read(target)
        record=read(native/(k+'.scan.json'))
        self.assertEqual(native_source(host,k,record['source'],target,doc),record['copy'])
        reflected=read(mirror/(k+'.reflect.json'))
        self.assertEqual(reflected['target'],sha(target))
        self.assertEqual(reflected['totalPairs'],10*doc['duration'])
        self.assertLess(reflected['maximumMm'],.001)
        self.assertEqual(reflected['flags'],0)
        return record,plan,sha(target),cue

    def test_replay(self):
        for k in '01':
            accept(*self.load(k))

    def test_tampered(self):
        original,plan,digest,cue=self.load('1')
        self.assertRaises(ValueError,accept,original,plan,digest,dict(cue,missOnPurpose=True))
        self.assertRaises(ValueError,accept,original,plan,self.load('0')[2],cue)
        for field,value in [('unresolved',1),('owner','unknown'),('pairs',[]),('holder',2.)]:
            bad=copy.deepcopy(original)
            bad['rows'][cue['frame']][field]=value
            self.assertRaises(ValueError,accept,bad,plan,digest,cue)

    def test_transfer_is_locked(self):
        record,plan,digest,cue=self.load('0')
        for t,amount in [(cue['frame'],.001),(0,float('nan')),(0,.3)]:
            bad=copy.deepcopy(plan)
            bad['frames'][t]['giverDelta'][1]=amount
            self.assertRaises(ValueError,accept,record,bad,digest,cue)


if __name__=='__main__':
    DATA=[Path(v).resolve(strict=True)for v in sys.argv[1:]]
    sys.argv=sys.argv[:1]
    unittest.main()
