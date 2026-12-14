"""Cross-work and reverse checks. Nothing in this file starts an engine."""
import unittest
from bounds import (np,sys,Path,tempfile,save,need,read,length,angle,controls,Giver,
                    reach,bend_for_distance,minimum_adjustment,evaluate,sha)
from joins import verify,sweep,surface
from check import mirror


class Limits(unittest.TestCase):
    def test_change_in_distance(self):
        r = np.full(4,250.)
        s = np.full(4,270.)
        fold = np.array([10.,40.,15.,20.])
        d = reach(r,s,fold)
        np.testing.assert_allclose(fold,bend_for_distance(r,s,d))
        self.assertLess(minimum_adjustment(r,s,d,30)['peakMm'],1e-8)
        v = minimum_adjustment(r,s,d,18)
        self.assertGreater(v['peakMm'],0)
        self.assertLessEqual(abs(np.diff(v['fold'])).max(),18.+1e-7)

    def test_straight(self):
        self.assertEqual(float(bend_for_distance(250,270,520)),0)
        self.assertAlmostEqual(float(bend_for_distance(250,270,20)),180.)


def check(args,bound,preview,out):
    root,prior,host,latest,twists,poles,cover,wrist = args
    samples = [verify(*args,k) for k in '01']
    sources = [s[3].coeff.copy() for s in samples]
    for k,record,other,coeff in zip('01',samples,samples[::-1],sources[::-1],strict=True):
        m,third,clav,s,p,u,proof = record
        doc,cue,*_ = controls(root,k)
        world = read(latest/(k+'.world.json'))
        b = read(bound/(k+'.json'))
        a = read(preview/(k+'.preview.json'))
        need(a['source']==b['capture']==proof['receipt'],'wrong clip')
        inverse = Giver(world,cue,slice(None,None,-1))
        rev = evaluate(inverse,doc['fps'])
        need(abs(rev['peakFixedFoldDeg']-b['peakFixedFoldDeg'])<1e-6,'reverse bend')
        for i,item in enumerate(b['tests']):
            need(abs(rev['tests'][i]['bothEnds']['peakMm']-item['bothEnds']['peakMm'])<1e-6,
                 'reverse adjustment')
        x,flip,shift = mirror(read(prior/(k+'.world.json')),cue)
        for first,second in zip(s.labels,other[3].labels,strict=True):
            need(np.array_equal(first,second),'incompatible samples')
        s.coeff = coeff
        predicted = (s.new.lower.as_matrix()-s.old.lower.as_matrix())@s.coeff
        err = s.trial-s.previous-predicted.transpose(0,2,1).reshape(s.trial.shape)
        s.err = length(err).max(axis=(0,2))*1000.
        result = []
        for item in a['changes']:
            t = item['tick']
            target = np.array(item['toDegrees'])
            e,bone,lower = sweep(third,t,*target)
            reflected = sweep(x,t,*(-target))[0][0]
            delta = length(e[0]*flip+shift-reflected)
            need(delta<1e-7,'wrong reflection')
            need(abs(length(e[0]-m.a[t])-m.r[t])<.001 and abs(length(m.c[t]-e[0])-m.s[t])<.001,
                 'bone length')
            counts,error = surface(s,t-s.section.start,lower[0])
            need(counts==item['estimate'] and error<.005,'other work gave a different seam')
            result.append(dict(tick=t,mirrorMm=float(delta),heldOutMm=error,counts=counts))
        need(all(a['afterPeak'][field]<=v+.0005 for field,v in a['beforePeak'].items()),'peak')
        save(out/(k+'.check.json'),dict(source=proof['receipt'],reverse=True,changes=result,
             forecast=sha(preview/(k+'.preview.json')),bound=sha(bound/(k+'.json'))))
        print(k,result)


if __name__=='__main__':
    res = unittest.main(argv=[sys.argv[0]],exit=False)
    if not res.result.wasSuccessful():
        sys.exit(1)
    if len(sys.argv)>1:
        args = [Path(v).resolve(strict=True) for v in sys.argv[1:]]
        out = Path(tempfile.mkdtemp(prefix='check-',dir=args[0]/'arcbound'))
        print(out,flush=True)
        check(args[:-2],args[-2],args[-1],out)
