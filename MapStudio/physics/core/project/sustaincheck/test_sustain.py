import unittest
from assess import effect, phase_metrics
from windows import spans, measures, joint_windows


def sample(gap=-.1):
    return dict(gapMM=gap,bones={'RightFoot':gap,'RightShin':.1},crossings={},
                ground={'Left':dict(gapMM=.1,driftMM=.1,support=True),'Right':dict(gapMM=5.)})


def point(a,b,i=1,j='RightFoot',impulse=.1,d=(.2,.3)):
    def end(row,x):
        return dict(proxyBoneGapMM=row['bones'][j],directMM=x)
    return dict(timeFrame=i/8,joint=j,impulse=impulse,start=end(a,d[0]),end=end(b,d[1]))


def inspect(rows,events):
    filters,cells=measures(rows,events,192,24,9.8,[0,-9.81,0])
    return filters['all'],joint_windows(cells,rows,192,24,filters['cutoffNs'])


class Sustained(unittest.TestCase):
    def test_short_and_long(self):
        v=spans({1:1,2:1,4:1,5:1,6:1},192,24)
        self.assertEqual(v['ranges'],[[.125,.25],[.5,.75]])
        self.assertEqual(v['longest'],[4,6])
        self.assertEqual(v['maxGapSteps'],1)
        self.assertAlmostEqual(v['effectiveMS'],5*1000/192)
        self.assertLess(spans({1:1,2:.001},192,24)['effectiveMS'],5.3)

    def test_threshold_and_grouping(self):
        a=sample()
        small=point(a,a,impulse=.026)
        filters,_=inspect([a,a],[small])
        self.assertEqual(filters['any']['steps'],1)
        self.assertEqual(filters['loaded']['steps'],0)
        filters,strict=inspect([a,a],[small,small])
        self.assertEqual(filters['loaded']['steps'],1)
        self.assertEqual(strict['5']['steps'],1)
        self.assertEqual(strict['0']['steps'],0)

    def test_endpoint_join(self):
        a,b=sample(-1),sample(1)
        filters,_=inspect([a,b],[point(a,b,d=(6,.1))])
        self.assertEqual(filters['near']['steps'],0)
        self.assertEqual(filters['separated']['steps'],0)
        filters,_=inspect([b,b],[point(b,b)])
        self.assertEqual(filters['separated']['steps'],1)

    def test_simultaneous_miss(self):
        a=sample()
        filters,strict=inspect([a,a],[point(a,a),point(a,a,j='RightShin')])
        self.assertEqual(filters['backed']['steps'],1)
        self.assertEqual(strict['5']['steps'],0)
        self.assertIn('separated',strict['failed'])

    def test_penetration(self):
        a,b=sample(),sample(-127)
        filters,strict=inspect([a,b],[point(a,b)])
        self.assertEqual(filters['loaded']['steps'],1)
        self.assertEqual(strict['10']['steps'],0)
        self.assertEqual(filters['bounded']['steps'],0)

    def test_ground_and_crossing(self):
        a,b=sample(),sample()
        b['ground']['Left']['driftMM']=1.5
        self.assertEqual(inspect([a,b],[point(a,b)])[1]['5']['steps'],0)
        b=sample()
        b['crossings']={'LeftThigh-RightThigh':1}
        self.assertEqual(inspect([a,b],[point(a,b)])[1]['5']['steps'],0)

    def test_no_contact_drift(self):
        poses=[dict(box=[i*.1,0,i*.2],forces={}) for i in range(4)]
        filters,_=measures([sample()]*4,[],192,24,1,[0,-10,0])
        measured=effect(dict(contact=poses,free=poses),[],filters,192,24)
        self.assertEqual(measured['deltaMM'],0)
        self.assertGreater(measured['observedTravelXZMM'][0],299.)
        with self.assertRaises((ValueError,AssertionError)):
            effect(dict(contact=poses,free=poses[::-1]),[],filters,192,24)

    def test_phase_alignment(self):
        def frame(t):
            return dict(joints={k:[t,0,0] for k in ('LeftFoot','RightFoot','Pelvis','LeftShin','RightShin')})
        phase=[0,.25,2]
        clock=dict(all=dict(loaded=dict(longest=[1,8]),backed=dict(longest=None)))
        args=[list(map(frame,phase)),list(map(frame,range(3)))]
        v=phase_metrics(*args,phase,clock,192,24)
        self.assertAlmostEqual(v['matched']['RightFoot']['loaded']['ratio'],.25)
        extended=[0,.25,1,1.5,2]
        v=phase_metrics(list(map(frame,extended)),args[1],extended,clock,192,24)
        self.assertEqual(v['matched']['Pelvis']['maxPathDeviationMM'],0)
        self.assertEqual(v['baseFrames'],3)
        self.assertEqual(v['frames'],5)
        with self.assertRaises(ValueError):
            phase_metrics(*args,[0,0,2],clock,192,24)


if __name__=='__main__':
    unittest.main()
