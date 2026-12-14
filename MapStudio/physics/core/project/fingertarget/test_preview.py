"""Run with python -B -X utf8 test_preview.py PATH_TO_CHECKED_TRIAL."""
import sys,unittest
from pathlib import Path
from copy import deepcopy
from check import read,sha,need
ROOT=None

def review(plan,check,replay):
    need(check['copy']==plan['copy'] and check['source']==plan['source'],'wrong source')
    need(check['target']==replay['target'],'wrong replay')
    rows=check['rows']
    need(len(rows)==len(plan['frames'])==replay['checkedReverse']+replay['unchanged'],'frame count')
    need(replay['maxGapDifferenceMm']<.001 and replay['maxMirrorMm']<.001,'relocation error')
    need(check['changes']==[f['tick']for f in plan['frames']if f['joints']],'wrong selection')
    need(check['peakStep']<9,'joint discontinuity')
    for t,r in enumerate(rows):
        need(r['tick']==plan['frames'][t]['tick']==t and not r['flags'],'bad interval')
        need(len(r['closest'])==10 and min(p['mm'] for p in r['closest'])>0,'collision or missing pair')
        if t in plan['active']:
            need(len(r['fingers'])==2,'missing patch')
            for d in r['fingers']:
                need(0<d['after']['patch']<min(2.5,d['before']['patch']),'distal patch')
        if t not in check['changes']:
            need(r['geometry']==r['original'],'untouched frame changed')
        else:
            need(r['baselineMm']<.002 and r['afterSelf'][0]==0,'finger overlap')
            need(r['afterSelf'][1]<=r['beforeSelf'][1],'glove count increased')
        if 'quarterSkinPairs' in r:
            need(len(r['quarterSkinPairs'])==3 and not any(r['quarterSkinPairs']),'interpolated crossing')
            baseline=r['beforeSelf'] if 'beforeSelf'in r else rows[t-1]['beforeSelf']
            need(max(r['quarterOtherPairs'])<=baseline[1],'interpolated glove count')

class TestPreview(unittest.TestCase):
    def trial(self,k):
        if ROOT is None:self.skipTest('supply a capture directory on the command line')
        path=ROOT/(k+'.target.json')
        check=read(ROOT/(k+'.check.json'))
        self.assertEqual(check['target'],sha(path))
        return read(path),check,read(ROOT/(k+'.replay.json'))

    def test_checked_pair(self):
        for k in '01':review(*self.trial(k))

    def test_unresolved_and_regressions(self):
        plan,check,replay=self.trial('0')
        for key,value in [('flags',['unresolved']),('afterSelf',[1,0]),('afterSelf',[0,100]),
                          ('quarterSkinPairs',[0,1,0]),('quarterOtherPairs',[50,0,0])]:
            bad=deepcopy(check)
            bad['rows'][plan['active'][0]][key]=value
            with self.assertRaises(ValueError):review(plan,bad,replay)

    def test_reject_foreign_pack(self):
        a,b,c=self.trial('0')
        with self.assertRaises(ValueError):review(self.trial('1')[0],b,c)

if __name__=='__main__':
    ROOT=Path(sys.argv.pop(1))
    unittest.main()
