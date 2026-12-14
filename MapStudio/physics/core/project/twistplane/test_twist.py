"""Cross-work prediction, signs, shoulder preservation and cap checks."""
import unittest
from seam import (sys,Path,Seam,controls,read,sha,need,save,tempfile,np,unit,length,
                  pierce,Rotation,temporal_twist,Giver)
from plan import roll
from check import mirror
from fit import angle


class Primitive(unittest.TestCase):
    def test_strict(self):
        base = np.array([[[0.,0.,0.],[1.,0.,0.],[0.,1.,0.]]])
        crossing = np.array([[[.1,.1,-1],[.1,.1,1],[.1,.2,1]]])
        self.assertTrue(pierce(crossing,base)[0])
        self.assertFalse(pierce(base,base)[0])
        self.assertFalse(pierce(crossing+[0,0,1],base)[0])

    def test_transfer(self):
        axis = np.array([[0.,0.,1.]]*4)
        delta = np.array([0.,1.5,-3.,0.])
        rot = Rotation.from_rotvec(axis*np.radians(delta[:,None]))
        np.testing.assert_allclose(temporal_twist(rot,axis),np.diff(delta))
        self.assertLess(abs(temporal_twist(rot,axis).sum()),1.e-8)


def verify(root,prior,host,cover,fit,out):
    assets = [Seam(root,prior,host,cover,k) for k in '01']
    for k,own,other in zip('01',assets,assets[::-1],strict=True):
        doc,cue,*_ = controls(root,k)
        for a,b in zip(own.labels,other.labels,strict=True):
            need(np.array_equal(a,b),'cross-work topology')
        proposal = read(fit/(k+'.twist.json'))
        report = read(fit/(k+'.report.json'))
        need(report['target']==sha(fit/(k+'.twist.json')) and proposal['copy']==sha(host/(k+'.directorpack')),
             'wrong source')
        bottom = np.degrees([r['forearmRadians'] for r in proposal['frames']])
        new = roll(own.model,bottom)
        rolled = temporal_twist(new.lower,new.c-new.b)
        old = temporal_twist(own.model.lower,new.c-new.b)
        need(np.max(abs(rolled-old-np.diff(bottom)))<.00001 and abs((rolled-old).sum())<.00001,
             'wrong sign or endpoint')
        for key,v in report['metrics'].items():
            need(v['after']<=v['before']+1.e-6,('peak increase',key))
        reflected,_,_ = mirror(read(host/(k+'.world.json')),cue)
        transformed = roll(reflected,-bottom)
        mirrorError = np.max(abs(temporal_twist(transformed.lower,transformed.c-transformed.b)+rolled))
        need(mirrorError<1.e-6,'reflection changed axial rate')
        rev = Giver(read(host/(k+'.world.json')),cue,slice(None,None,-1))
        reverse = roll(rev,bottom[::-1])
        reverseError = np.max(abs(temporal_twist(reverse.lower,reverse.c-reverse.b)+rolled[::-1]))
        need(reverseError<1.e-6,'reverse')
        # Apply the other object's fit coefficients without using this
        # object's differences. Test every existing broad-phase seam pair.
        err = (own.new.lower.as_matrix()-own.old.lower.as_matrix())@other.coeff
        residual = (own.trial-own.previous)-err.transpose(0,2,1).reshape(own.trial.shape)
        own.err = length(residual).max(axis=(0,2))*1000
        own.delta = own.new.lower.as_matrix()@other.coeff
        own.cache = {}
        own.near = []
        own.verify()
        comparisons = []
        for item in report['samples']:
            t = item['tick']
            estimate = own.scan(t-own.section.start,bottom[t])
            comparisons.append(dict(tick=t,prediction=item['estimate'],otherFit=estimate))
        drift = sum(row['prediction']!=row['otherFit'] for row in comparisons)
        result = dict(target=report['target'],trial=proposal['copy'],mirrorErrorDeg=float(mirrorError),
                      reverseErrorDeg=float(reverseError),otherFitMismatchFrames=drift,
                      oldTwistSumDeg=float(old.sum()),newTwistSumDeg=float(rolled.sum()),
                      oldTwistAbsDeg=float(abs(old).sum()),newTwistAbsDeg=float(abs(rolled).sum()),
                      maxOtherWorkBroadPhaseMm=float(max(own.near)),comparisons=comparisons)
        save(out/(k+'.cross.json'),result)
        print(k,{a:v for a,v in result.items() if a!='comparisons'},flush=True)


if __name__=='__main__':
    result = unittest.main(argv=[sys.argv[0]],exit=False)
    if not result.result.wasSuccessful():
        sys.exit(1)
    if len(sys.argv)>1:
        args = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
        out = Path(tempfile.mkdtemp(prefix='cross-',dir=args[0]/'twistplane'))
        print(out,flush=True)
        verify(*args,out)
