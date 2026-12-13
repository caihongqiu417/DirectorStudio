"""Re-run the original v4 and compare the two first-frame fitters offline."""
import sys
from pathlib import Path
from time import perf_counter
from hashlib import sha256
sys.dont_write_bytecode=True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from score_look import read, weights, ShotStream, write, np, cv2, json
from accelerate import ref
from shot import fit


def verify(folder):
    first = read(folder/'0-beauty.png')
    key = read(folder/'0-lit.png')
    w = weights/'surface.json'
    net = ShotStream(w)
    times={'numpy':[], 'native':[]}
    for i in range(12):
        for name in (['numpy','native'] if i%2==0 else ['native','numpy']):
            start=perf_counter()
            matrix,report=fit(key, first, net.basis, None if name=='numpy' else net.lib.keyMoments)
            times[name].append((perf_counter()-start)*1000)
            if name=='numpy':
                base=matrix
                choice=report['choice']
            else:
                accel=matrix
                selected=report['choice']
        assert choice==selected
        assert np.array_equal(base,accel),float(abs(base-accel).max())
    checkpoint=(folder/'map.f32').read_bytes()
    assert net.hidden.tobytes()+base.tobytes()==checkpoint
    reference=ref.Stream(w)
    delta,max_channel=0,0
    for i in range(97):
        surface=read(folder/f'{i}-surface.png')
        expected=reference.step(surface,first if i==0 else None,calibrate=i==0)
        actual=read(folder/f'{i}-v4.png')
        error=cv2.absdiff(expected,actual)
        delta+=int(error.sum())
        max_channel=max(max_channel,int(error.max()))
    assert max_channel<=1
    result=dict(fitTimesMs=times,fitMedianMs={k:float(np.median(v)) for k,v in times.items()},
                choice=choice,identicalMap=True,mapSHA256=sha256(checkpoint).hexdigest(),
                v4ReferenceDifference=dict(frames=97,max=max_channel,mae=delta/(97*key.size)))
    print(folder.name,result['fitMedianMs'],result['v4ReferenceDifference'],flush=True)
    return result


if __name__=='__main__':
    root=Path(sys.argv[1])
    data={s:verify(root/'live'/s) for s in ('arch','garden')}
    for scene in data:
        report=json.loads((root/'live'/(scene+'.json')).read_text())
        assert len(report['local']['rows'])==97
        for i,r in enumerate(report['local']['rows']):
            assert r['i']==i
    write(root/'audit.json',data)
