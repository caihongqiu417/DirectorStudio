"""Small in-memory negative cases and an optional read-only check of both real jobs."""
import io,os,struct,unittest
from pathlib import Path
from measure import Frame,unchanged_hands,vec,read,sha

def frame(change=None):
    b=bytearray(struct.pack('<i',5))
    for i in range(5):
        b.extend(struct.pack('<ii',1,1)+b'm'+struct.pack('<i',1))
        x=1. if i==change else 0.
        b.extend(struct.pack('<9f',x,0,0,x,1,0,x,0,1))
    return bytes(b)

class Checks(unittest.TestCase):
    def test_reject_incomplete_frame(self):
        with self.assertRaises(ValueError):Frame(io.BytesIO(frame()[:-1]),5)
        with self.assertRaises(ValueError):Frame(io.BytesIO(frame()),6)

    def test_reject_hand_and_pose_changes(self):
        old=Frame(io.BytesIO(frame()),5)
        shift=vec(dict(x=1,y=0,z=0))
        for i in range(4):
            with self.assertRaises(ValueError):
                unchanged_hands(old,Frame(io.BytesIO(frame(i)),5),shift,5)
        moved=Frame(io.BytesIO(frame(4)),5)
        self.assertEqual(unchanged_hands(old,moved,shift,5),0.)
        with self.assertRaises(ValueError):unchanged_hands(old,moved,shift/2,5)

    @unittest.skipUnless('HOLD_CAPTURE'in os.environ,'set HOLD_CAPTURE to the Player job')
    def test_host_and_measurements(self):
        job=Path(os.environ['HOLD_CAPTURE']).resolve()
        original=job.parents[1]/'retreat/world-1opy8km6'
        log=(job/'player.log').read_text('utf8',errors='replace')
        self.assertIn('READBACK_COMPLETE',log)
        self.assertEqual(log.count('RESTORED_PREVIEW'),2)
        self.assertEqual(log.count('WORLD_REVERSE_OK'),2)
        records=read(job/'report.json')
        self.assertEqual({r['k'] for r in records},{'0','1'})
        for item in records:
            k=item['k']
            self.assertEqual(sha(job/(k+'.world.json')),sha(original/(k+'.world.json')))
            self.assertEqual(sha(job/(k+'.directorpack')),item['copy'])
            reports=list(job.glob('measure-*/'+k+'.measure.json'))
            self.assertTrue(reports)
            for path in reports:
                report=read(path)
                self.assertEqual(report['states'],sha(job/(k+'.states.json')))
                self.assertEqual(report['diff'],item['diff'])
                self.assertEqual(report['diff'],sha(job/(k+'.diff.bin')))
                self.assertEqual(report['changed'],item['changed'])
                self.assertEqual(report['checkedGroups'],520)
                self.assertEqual(report['flags'],0)
                self.assertEqual(len(report['intervals']),51)
                self.assertTrue(report['fourHandsExact'])
                self.assertLess(report['maxVertexErrorMm'],.001)
                self.assertLess(report['focusMaximumMm'],1.5)
                self.assertTrue(all(len(r['closest'])==10 and r['minimumMm']>0 for r in report['rows']))

if __name__=='__main__':unittest.main()
