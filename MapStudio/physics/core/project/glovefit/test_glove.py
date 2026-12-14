"""Unit checks and regression tests for the measured glove trial."""
from copy import deepcopy
import unittest
from solveglove import Path,sys,np,read,sha,need,weights,Rotation,as_object
from checkglove import indices,joint_changes

def accept(plan,results,origin):
    need(results['native'] and not results['flags'] and results['copy']==plan['copy'],'wrong source')
    need(results['jointMaxDeg']<.001 and results['vertexMaxMm']<.01,'invalid replay')
    need(results['patchMaxChangeMm']<.01 and results['peakChangeDeg']<9,'grip target moved')
    need(origin['maxMirrorMm']<1e-7 and origin['maxWorldDeg']<.001 and origin['maxWorldMm']<.01,
         'invalid relocation')
    a,b,ramp=results['window']
    rows=results['rows']
    need(len(rows)==len(plan['frames'])==origin['frames'],'timeline')
    for t,(row,item)in enumerate(zip(rows,plan['frames'])):
        need(row['tick']==item['tick']==t,'wrong time')
        need(len(row['closest'])==10 and min(m['mm']for m in row['closest'])>0 and not row['flags'],
             'contact or unresolved')
        if a<=t<=b:
            need(len(item['joints'])==9,'partial adjustment')
            checks=[row['self']]
            if t>a:
                need(len(row['quarter'])==3,'missing sample')
                checks+=row['quarter']
            for s in checks:
                need(len(s['byDigit'])==10 and not sum(s['byDigit'].values()) and s['pairs']==0,
                     'overlap between digits')
        elif weights(t,a,b,ramp)>0:need(len(item['joints'])==3,'transition')
        else:need(not item['joints'] and row['geometry']==row['base'],'changes outside window')
    need(len(origin['rows'])==b-a+2*ramp-1,'incomplete comparison')
    # This predicate only applies to different digits. Preserve the negative findings.
    for row in origin['rows']:
        for metric in ['sameLabelSameMaterial','sameDigitCuff','palm']:
            need(metric in row['now']and metric in row['previous'],'missing self-contact detail')

class TestContract(unittest.TestCase):
    def test_transition_and_restore(self):
        self.assertEqual([round(weights(t,7,12,3)*3)for t in range(4,16)],[0,1,2,3,3,3,3,3,3,2,1,0])

    def test_geometry(self):
        h=np.array([[[0.,0,0],[2.,0,0],[0.,2,0]],[[1.,-1,-1],[1.,-1,1],[1.,4,0]]])
        labels=np.array([2,3])
        self.assertEqual(len(indices(h,h,labels)),1)
        self.assertEqual(len(indices(h,h,np.array([2,2]))),0)
        self.assertEqual(len(indices(h,h,np.array([2,2]),True)),1)
        moved=h.copy()
        moved[1,:,0]+=4
        self.assertEqual(len(indices(moved,h,labels)),0)

    def test_ids(self):
        q=Rotation.identity()
        source=dict(tick=2,joints=[])
        entries=[dict(id=f'{d}.0',before=as_object(q),delta=as_object(q))for d in [2,3,4]]
        chains=[[(None,None,q)]]*5
        def check(keys):return joint_changes(dict(tick=2,joints=keys),source,chains,2,[3,20,3])
        self.assertEqual(sorted(check(entries)),[2,3,4])
        with self.assertRaises(ValueError):check(entries[:-1])
        with self.assertRaises(ValueError):check(entries[::-1])

class TestEvidence(unittest.TestCase):
    def load(self,k):
        if DATA is None:self.skipTest('supply fit and native directories')
        fit,out=DATA
        target=fit/(k+'.target.json')
        data=out/(k+'.check.json')
        origin=read(out/(k+'.origin.json'))
        scan=read(data)
        self.assertEqual(scan['target'],sha(target))
        self.assertEqual(origin['measurement'],sha(data))
        return read(target),scan,origin

    def test_native(self):
        for k in '01':accept(*self.load(k))

    def test_detect_regression(self):
        target,scan,origin=self.load('0')
        self.assertRaises(ValueError,accept,self.load('1')[0],scan,origin)
        t=scan['window'][0]+1
        for field in ['flags','quarter']:
            bad=deepcopy(scan)
            if field=='flags':bad['rows'][t]['flags']=['unresolved']
            else:bad['rows'][t]['quarter'][1]['byDigit']['2-3']=1
            self.assertRaises(ValueError,accept,target,bad,origin)

DATA=None
if __name__=='__main__':
    if len(sys.argv)==3:
        DATA=[Path(v).resolve(strict=True)for v in sys.argv[1:]]
        sys.argv=sys.argv[:1]
    unittest.main()
