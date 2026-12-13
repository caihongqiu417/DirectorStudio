"""Score isolated, untouched proxy videos, using geometry only for scoring."""
import argparse
import hashlib
import sys
import time
from temporal import Stream, Path, cv2, np, json

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools'))
from learn_preview import load, same_camera, temporal, temporal_summary, scores, summary, mae


def stats(ms):
    return dict(firstMs=ms[0], p50Ms=float(np.median(ms[1:])),
                p95Ms=float(np.percentile(ms[1:], 95)), fps=1000/float(np.mean(ms[1:])))


def save(path, bgr):
    if not cv2.imwrite(str(path), bgr):
        raise ValueError(path)


def evaluate(source, weights, dest, start, end, flip=False, anchor=False):
    dest.mkdir(parents=True, exist_ok=False)
    track = json.loads((source/'sequence.json').read_text(encoding='utf-8-sig'))['track'][start:end]
    assert len(track) % 2 == 0 and len(track) >= 4
    midpoint = start + len(track)//2
    kinds = ['block', 'surface']
    models = {kind: Stream(weights/(kind+'.json')) for kind in kinds}
    names = [tag for kind in kinds for tag in (kind, kind+'Still', kind+'Time')]
    if anchor:
        assert not flip
        names.extend(k+'Seed' for k in kinds)
        seeded = {kind: Stream(weights/(kind+'.json')) for kind in kinds}
    metrics, motion, revisited, timings = [], [], [], {k: [] for k in kinds}
    previous = None
    fps = 1 / (track[1]['time'] - track[0]['time'])
    assert all(abs((t['time']-track[0]['time'])*fps-i)<1e-4 for i,t in enumerate(track))
    first = cv2.imread(str(source / 'frames' / f'{start:04d}' / 'block.png'))
    shape = first.shape[:2]
    for i in range(start, start+len(track)):
        frame = load(source, i, shape, surface=True)
        for kind, model in models.items():
            bgr = cv2.cvtColor(frame[kind], cv2.COLOR_RGB2BGR)
            if flip:
                bgr = cv2.flip(bgr, 1)
            before = time.perf_counter()
            ref = cv2.cvtColor(frame['beauty'], cv2.COLOR_RGB2BGR) if anchor and i==start else None
            result = model.step(bgr, ref, calibrate=anchor)
            timings[kind].append(1000*(time.perf_counter()-before))
            if flip:
                result = cv2.flip(result, 1)
            frame[kind+'Time'] = cv2.cvtColor(result, cv2.COLOR_BGR2RGB)
            # For the anchored ablation, keep the same fitted palette
            # while dropping just the prior recurrent state.
            cold = Stream(weights/(kind+'.json'))
            if anchor:
                frame[kind+'Seed'] = cv2.cvtColor(seeded[kind].step(bgr, ref),cv2.COLOR_BGR2RGB)
                cold.palette = model.palette
            single = cold.step(bgr) if ref is None else ref
            if flip:
                single = cv2.flip(single, 1)
            frame[kind+'Still'] = cv2.cvtColor(single, cv2.COLOR_BGR2RGB)
            if i == start:
                assert np.array_equal(result, single)
        folder = dest / f'{i:04d}'
        folder.mkdir()
        for key in names + ['beauty']:
            save(folder / (key+'.png'), frame[key][..., ::-1])
        # Never count a supplied reference or its matching return camera.
        if anchor and i in (start, start+len(track)-1):
            continue
        old = None
        if i >= midpoint:
            j = start + len(track)-1-(i-start)
            old = load(source, j, shape, surface=True)
            assert same_camera(frame, old)
            for name in names:
                old[name] = cv2.cvtColor(cv2.imread(str(dest/f'{j:04d}'/(name+'.png'))), cv2.COLOR_BGR2RGB)
            d = {n: frame[n].astype(np.float32)-old[n] for n in names+['beauty']}
            revisited.append(dict(index=i, paired=j, **{n: mae(d[n]-d['beauty']) for n in names}))
        if previous is not None:
            motion.append(dict(index=i, **temporal(frame, previous, old, names)))
        previous = frame
        metrics.append(dict(index=i, sha256=frame['hash'], **scores(frame, names)))
    report = dict(source=str(source), fps=fps, flip=flip, anchor=anchor, shape=shape,
                  weights={k: hashlib.sha256((weights/(k+'.json')).read_bytes()).hexdigest() for k in kinds},
                  scores=summary(metrics, names), motion=temporal_summary(motion, names),
                  roundTrip={n: float(np.mean([r[n] for r in revisited])) for n in names},
                  cpu={k: stats(v) for k,v in timings.items()})
    (dest/'report.json').write_text(json.dumps(dict(report=report, frames=metrics, motion=motion,
         revisited=revisited, inferenceMs=timings), indent=2, allow_nan=False), encoding='utf8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for key in ('source', 'weights', 'dest'):
        parser.add_argument(key, type=Path)
    parser.add_argument('--start', type=int, default=24)
    parser.add_argument('--end', type=int, default=72)
    parser.add_argument('--flip', action='store_true')
    parser.add_argument('--anchor', action='store_true')
    evaluate(**vars(parser.parse_args()))
