"""Check SD-Turbo against ordinary surfaces on a held-out camera path."""
import sys
from pathlib import Path
from learn_preview import load, same_camera, temporal, temporal_summary, scores, summary, save_json, cv2, np, mae

root = Path(sys.argv[1])
test = ('block2', 'surface2', 'surface3')
names = ('block', 'surface', *test)
outbound, pairs, rows, revisited = {}, [], [], []
prev = None
for i in range(24, 72):
    frame = load(root, i, (288, 512), surface=True)
    for name in test:
        frame[name] = cv2.cvtColor(cv2.imread(str(root / name / f'{i:04}.jpg')), cv2.COLOR_BGR2RGB)
        source = cv2.cvtColor(cv2.imread(str(root / name / f'{i:04}-input.jpg')), cv2.COLOR_BGR2RGB)
        # Verify pass and camera. Compression differs between PNG and JPEG.
        err = mae(frame[name[:-1]].astype(np.float32)-source)
        if err > 12:
            raise ValueError(f'Check camera and pass {i} {name}, input mismatch {err}')
    rows.append(dict(index=i, **scores(frame, names)))
    old = None
    if i < 48:
        outbound[i] = frame
    else:
        match = next(j for j, f in outbound.items() if same_camera(frame, f))
        old = outbound[match]
        diff = {n: frame[n].astype(np.float32) - old[n] for n in (*names, 'beauty')}
        revisited.append(dict(index=i, paired=match, **{n:mae(diff[n]-diff['beauty']) for n in names}))
    if prev:
        pairs.append(dict(index=i, **temporal(frame, prev, old, names)))
    prev = frame

report = dict(scores=summary(rows, names), motion=temporal_summary(pairs, names),
              roundTrip={n:float(np.mean([r[n] for r in revisited])) for n in names})
print(report)
save_json(root / 'quality.json', dict(report=report, frames=rows, pairs=pairs, revisited=revisited))
