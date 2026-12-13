"""Quantify the actual browser frames, the unencoded model and the recording."""
import sys
from pathlib import Path
import json
import hashlib
from time import perf_counter
import cProfile
import pstats
import os

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from accelerate import FastStream, ref, np, cv2, SHAPE


def read(path):
    frame = cv2.imread(str(path))
    assert frame.shape == SHAPE
    return frame


def compare(a, b):
    d = cv2.absdiff(a, b)
    return dict(mae=float(d.mean()), maximum=int(d.max()),
                pixels=int(np.count_nonzero(d.any(axis=2))))


def quality(folder, count, kind='surface', first=None, flip=False):
    files = [folder/f'{i}.jpg' for i in range(count)]
    if not files[0].exists():
        files = [folder/f'{i:04d}'/f'{kind}.png' for i in range(24,72)]
    frames = [read(p) for p in files]
    if flip:
        frames = [cv2.flip(x,1) for x in frames]
    path = weights/(kind+'.json')
    old, fast = ref.Stream(path), FastStream(path)
    independent = ref.Stream(path)
    rows = []
    digest = hashlib.sha256()
    for i, image in enumerate(frames):
        digest.update(image)
        if i==96:
            old.reset()
            fast.reset()
        assert np.array_equal(ref.proxy(image),fast._reduce(image))
        times, predictions = [], []
        for net in ((old,fast) if i%2==0 else (fast,old)):
            start = perf_counter()
            prediction = net.step(image, first if not i else None, calibrate=first is not None)
            times.append((perf_counter()-start)*1000)
            predictions.append(prediction)
        if i%2:
            times.reverse()
            predictions.reverse()
        assert np.array_equal(old.memory,fast.memory)
        delta = compare(*predictions)
        row = dict(frame=i,ms=times,delta=delta)
        if count==97:
            independent.reset()
            row['memoryEffect']=compare(predictions[0],independent.step(image))
            if i==0:
                original=predictions[0]
            if i in (24,48,96):
                row['returnInput']=compare(frames[0],image)
                row['returnOutput']=compare(original,predictions[0])
        rows.append(row)
    return dict(inputBGR=digest.hexdigest(),frames=len(rows),rows=rows,
                maxError=max(x['delta']['maximum'] for x in rows),
                meanAbsoluteError=sum(x['delta']['mae'] for x in rows)/count,
                changedPixels=sum(x['delta']['pixels'] for x in rows))


def usage(folder, name):
    report = json.loads((folder/(name+'.json')).read_text())
    seq = [json.loads(line) for line in (folder/'usage.jsonl').read_text().splitlines()]
    sample = [row for row in seq if report['start'] <= row['time']*1000 <= report['end']]
    if not sample:
        return {}
    peak = {k:max(r['rssMiB'].get(k,0) for r in sample) for k in ('browser','worker','runner')}
    seconds = sample[-1]['time']-sample[0]['time']
    cpu = {k:sum(r['cpuSeconds'].get(k,0) for r in sample[1:])/seconds for k in peak} if seconds else {}
    return dict(samples=len(sample),machineCPU=np.mean([r['machineCPU'] for r in sample]),
                peakMiB=peak,coreEquivalents=cpu)


def main(root):
    original = root/'proof02'/'legacy'
    direct = root/'proof02'/'jpeg'
    live = root/'live02'
    inputs = weights.parents[1]/'stream/turbo/frames'
    key = read(inputs/'0024/beauty.png')
    tests = dict(jpeg=quality(direct,48),surface=quality(inputs,48),
                 mirror=quality(inputs,48,flip=True),block=quality(inputs,48,'block'),
                 palette=quality(inputs,48,first=key),
                 arch=quality(live/'arch',97),garden=quality(live/'garden',97))
    for name,result in tests.items():
        print(name,result['frames'],result['changedPixels'],result['maxError'])
    browser = []
    for i in range(48):
        old = read(original/f'{i}.png')
        assert (original/f'{i}.jpg').read_bytes()==(direct/f'{i}.jpg').read_bytes()
        assert (original/f'{i}.jpg').read_bytes()==(root/'blobproof/blob'/f'{i}.jpg').read_bytes()
        browser.append(dict(frame=i,delta=compare(old,read(direct/f'{i}.png')),
                            asyncDelta=compare(old,read(root/'blobproof/blob'/f'{i}.png')),
                            rawDelta=compare(old,read(root/'proof02/rgba'/f'{i}.png'))))
    print('browser',sum(r['delta']['pixels'] for r in browser),'pixels')
    resources = {}
    for folder in ('old02','live02','paired02'):
        names = ['arch','arch-24','garden','garden-24'] if folder!='paired02' else [
            'jpeg-surface','legacy-surface','rgba-surface']
        resources[folder] = {n:usage(root/folder,n) for n in names}
    for folder in ('sustained','sustained02'):
        resources[folder]=usage(root/folder,'soak')
    resources['noroute']={n:usage(root/'noroute',n) for n in ('legacy-surface','jpeg-surface')}
    change = {}
    for layer in ['source','output']:
        base = read(live/f'arch-candidate-{layer}.png')
        change[layer]={n:compare(base,read(live/f'arch-{n}-{layer}.png')) for n in ['swap','restored','reopened']}
    # A deliberately abrupt cut across independent works. Compare with a
    # new stream on the very same target pixels to isolate history leakage.
    model = FastStream(weights/'surface.json')
    for i in range(8):
        model.step(read(live/'arch'/f'{i}.jpg'))
    target = read(live/'garden/0.jpg')
    leaked = model.step(target)
    model.reset()
    clean = model.step(target)
    baseline = ref.Stream(weights/'surface.json').step(target)
    cut = dict(noReset=compare(baseline,leaked),reset=compare(baseline,clean))
    print('cut',cut,'edit',change)
    for name in ('arch','garden'):
        rows=tests[name]['rows']
        print(name,'returns',[(r['frame'],r['returnInput']['mae'],r['returnOutput']['mae'])
              for r in rows if 'returnInput' in r])
        print('history max',max((r['memoryEffect']['mae'],r['frame']) for r in rows))
    for name,cls in [('old',ref.Stream),('fast',FastStream)]:
        images = [read(inputs/f'{i:04d}/surface.png') for i in range(24,72)]
        net = cls(weights/'surface.json')
        with cProfile.Profile() as profile:
            for image in images:
                net.step(image)
        with (root/(name+'-profile.txt')).open('w',encoding='utf-8') as log:
            pstats.Stats(profile,stream=log).strip_dirs().sort_stats('tottime').print_stats()
    report = dict(python=sys.version,cv2=cv2.__version__,numpy=np.__version__,
                  tests=tests,browser=browser,cut=cut,edit=change,resources=resources)
    (root/'verified.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    assert not any(r['maxError'] for r in tests.values())
    assert not any(r['delta']['maximum'] or r['asyncDelta']['maximum'] for r in browser)
    assert not cut['reset']['maximum'] and cut['noReset']['maximum']
    assert all(x['swap']['pixels'] and not x['restored']['pixels'] and not x['reopened']['pixels']
               for x in change.values())


if __name__=='__main__':
    weights = Path(os.environ['ZAOJING_STREAM_WEIGHTS'])
    main(Path(sys.argv[1]))
