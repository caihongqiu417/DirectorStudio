"""Small data-independent regressions, plus optional actual-capture checks."""
import copy
import unittest
from clearance_fit import (Path, sys, np, changed_ticks, need, read, sha, controls, offsets,
                           Giver, check_source, arm, length)
from recheck import unchanged, subframes


class Contract(unittest.TestCase):
    def test_trigger_excludes_initial_hold(self):
        self.assertEqual(changed_ticks([.2,.7,1.5,2.,3.,7.]),([],[]))
        a,b = changed_ticks([.2,.3,1.52,1.50,.8,5.,6.])
        self.assertEqual(a,[3,4])
        self.assertEqual(b,[1,2,3,4,5])
        with self.assertRaises(ValueError):
            changed_ticks([.2,2.,.5])
        with self.assertRaises(ValueError):
            changed_ticks([.2,2.,float('nan')])

    def test_protected_transfer(self):
        a = dict(copy='orig',frames=[dict(tick=i,giverDelta=[0.]*3,receiverDelta=[0.]*3) for i in range(5)])
        b = copy.deepcopy(a)
        b['frames'][3]['giverDelta'][0] = .001
        self.assertEqual(unchanged(a,b,2),[3])
        for t,key in [(2,'giverDelta'),(3,'receiverDelta')]:
            c = copy.deepcopy(b)
            c['frames'][t][key][0] = .002
            with self.assertRaises(ValueError):
                unchanged(a,c,2)

    def test_fractional_proximity_and_reflection(self):
        prop = np.array([[[0.,0.,0.],[0.,.002,0.],[.002,0.,0.]]])
        pair = [(prop+[x,0.,.0003],prop) for x in [-.008,.008]]
        def closest(segments):
            return subframes(segments,0,1,8)[0]['minimumSample']
        first = closest(pair)
        mirrored = [(b*[-1,1,1]+[2,0,1],a*[-1,1,1]+[2,0,1]) for a,b in pair[::-1]]
        self.assertTrue(0<first['t']<1)
        self.assertAlmostEqual(first['mm'],.3)
        self.assertAlmostEqual(first['mm'],closest(mirrored)['mm'])


def captured(root,host,fit,proposal,report,current,prior):
    for k in '01':
        name = k+'.'
        doc,cue,rows,slots,copyid,_ = controls(root,k)
        t = cue['frame']
        plan = read(proposal/(name+'plan.json'))
        source = check_source(host,k,copyid)
        target = read(proposal/(name+'target.json'))
        delta = offsets(target,len(rows),t)
        changed = unchanged(read(fit/(name+'target.json')),target,t)
        proof = read(report/(name+'comparison.json'))
        scan = read(report/(name+'scan.json'))
        need(target['copy']==copyid and source==plan['source'] and proof['proposal']==check_source(
            current,k,sha(current/(name+'directorpack'))),'capture mismatch')
        need(sha(proposal/(name+'target.json'))==plan['target']==scan['target']==proof['target']
             and sha(fit/(name+'target.json'))==plan['parent'],'unbound target')
        need(proof['changed']==plan['changed']==changed and changed and min(changed)>t,'support')
        need(scan['mode']=='native' and scan['flags']==scan['unresolved']==0 and
             len(scan['rows'])==len(rows) and all(len(s['pairs'])==10 for s in scan['rows']),
             'incomplete ten-group scan')
        need(proof['nearBefore'] and not proof['nearAfter'] and scan['peakHoldMm']<=1.5,'handover')
        need(proof['parent']==check_source(prior,k,sha(prior/(name+'directorpack'))),'prior capture mismatch')
        clip = slice(t,proof['last']+1)
        estimated = Giver(read(host/(name+'world.json')),cue,clip).measure(delta[clip,0]*1000)
        for key,item in proof['metrics'].items():
            err = np.max(np.abs(estimated[key]-np.array(item['after'])))
            need(err<.002 and item['peakDifference']<.001,(k,key,'unexpected peak',err))
        need(proof['metrics']['bend']['maxIncreaseAtTick']<.001 and proof['maxExtraMm']<=5.,'pose')
        def acceleration(capture):
            elbow = arm(read(capture/(name+'world.json')),cue,'giver')[clip,1]
            second = length(np.diff(elbow,axis=0,n=2))
            return dict(tick=int(t+1+np.argmax(second)),mmPerFrameSquared=float(second.max()))
        print(k,'checked',changed,proof['newNearBetween'])
        print('Peak elbow second difference',acceleration(prior),acceleration(current))


if __name__=='__main__':
    result = unittest.main(argv=[sys.argv[0]],exit=False)
    if not result.result.wasSuccessful():
        sys.exit(1)
    if len(sys.argv)>1:
        captured(*(Path(arg).resolve(strict=True) for arg in sys.argv[1:]))
