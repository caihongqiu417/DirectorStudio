"""Unit checks and regression tests against the local hand preview."""
import unittest
from copy import deepcopy

from limit import (Path, sys, read, sha, blend, feather, angle, np, Rotation,
                   as_object, sample_set)
from audit import decode, summary, validate

DATA = None


class Limits(unittest.TestCase):
    def test_taper_is_symmetric_and_local(self):
        values = [feather(t, 6, 8, 4) for t in range(1, 14)]
        self.assertEqual(values, values[::-1])
        self.assertEqual(values[:3], [0., 0., .15625])
        self.assertEqual(values[5:8], [1., 1., 1.])
        a = Rotation.from_euler('x', 177, degrees=True)
        b = Rotation.from_euler('x', -177, degrees=True)
        self.assertAlmostEqual(angle(a.inv() * blend(a, b, .5)), 3.)

    def test_separate_surfaces(self):
        class Glove:
            exposed = []
        g = Glove()
        tri = np.array([[[0., 0., 0.], [2., 0., 0.], [0., 2., 0.]],
                        [[1., -1., -1.], [1., -1., 1.], [1., 4., 0.]]])
        def counts(label):
            return sample_set(g, np.asarray(label), tri, tri)
        self.assertEqual(counts([2, 2])['folds'], [[0, 1]])
        self.assertEqual(counts([2, 3])['cross'], 1)
        self.assertEqual(counts([2, 0])['palm'], 1)
        g.exposed = [0]
        self.assertEqual(counts([2, 2])['cuff'], 1)
        self.assertFalse(counts([2, 2])['folds'])

    def test_joint_rejection(self):
        q = Rotation.identity()
        keys = [dict(id=f'{d}.{j}', before=as_object(q), delta=as_object(q))
                for d in range(5) for j in range(3 if d < 2 else 1)]
        bones = [[(None, None, q)] * 3 for d in range(5)]
        def check(items, tick=1):
            return decode(dict(tick=tick, joints=items), 1, bones, {}, [3, 7, 3], True)
        self.assertEqual(sorted(check(keys)), [0, 1, 2, 3, 4])
        self.assertRaises(ValueError, check, keys, 2)
        self.assertRaises(ValueError, check, keys[:-1])
        self.assertRaises(ValueError, check, keys + keys[:1])
        bad = deepcopy(keys)
        bad[0]['before'] = as_object(Rotation.from_euler('z', 45., degrees=True))
        self.assertRaises(ValueError, check, bad)
        bad = deepcopy(keys)
        bad[0]['delta']['x'] = float('nan')
        self.assertRaises(ValueError, check, bad)

    def test_record(self):
        if DATA is None:
            self.skipTest('supply candidate and audit paths')
        fit, audit = DATA
        for k in '01':
            record = read(audit / (k + '.audit.json'))
            target = fit / (k + '.target.json')
            self.assertEqual(record['target'], sha(target))
            self.assertEqual(record['copy'], read(target)['copy'])
            validate(record)
            a, b, width = record['window']
            for failure in ['flags', 'timing', 'folds', 'cross', 'padErrorMm', 'peakStep']:
                bad = deepcopy(record)
                row = bad['rows'][a]
                sample = bad['samples'][width * 4 + 1]
                if failure == 'flags':
                    row['flags'] = ['unresolved']
                elif failure == 'timing':
                    sample['tick'] = 1.1
                elif failure == 'folds':
                    sample['now']['folds'] = sample['prior']['folds'] + [[0, 1]]
                elif failure == 'cross':
                    sample['now']['cross'] = 1
                else:
                    row[failure] = 10.
                bad['summary'] = summary(bad['window'], bad['samples'], bad['rows'])
                self.assertRaises(ValueError, validate, bad)


if __name__ == '__main__':
    if len(sys.argv) == 3:
        DATA = [Path(value).resolve(strict=True) for value in sys.argv[1:]]
        sys.argv = sys.argv[:1]
    unittest.main()
