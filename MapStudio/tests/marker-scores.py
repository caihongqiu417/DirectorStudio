"""Measure existing JPEG streams, with no resizing, tone mapping or retraining.
Use the Python environment of the temporal worker, with OpenCV and NumPy.
"""
import json
import sys
from pathlib import Path
import cv2
import numpy as np

root = Path(sys.argv[1])
run = json.loads((root / 'latency.json').read_text(encoding='utf-8'))
count = run['frames']


def frame(name, number):
    img = cv2.imread(str(root / name / f'{number:04}.jpg'))
    assert img is not None and img.shape == (288, 512, 3)
    return img


def mae(a, b):
    return float(np.mean(cv2.absdiff(a, b)))


result = {'sha256': run['sha256'], 'frames': count, 'renderDevice': run['renderer'],
          'units': 'mean absolute channel difference in decoded 8-bit RGB, 0 to 255'}
for name, info in run['passes'].items():
    assert info['identicalInputs'] == count
    measures = []
    for i in range(count):
        goal, raw, predicted, back = (frame(key, i) for key in
                                      ['beauty', name+'-in', name, name+'-back'])
        measures.append([mae(raw, goal), mae(predicted, goal), mae(back, predicted)])
    values = np.asarray(measures)
    result[name] = {k: v for k, v in info.items() if k != 'timings'}
    result[name].update(inputError=float(values[:, 0].mean()),
                        predictedError=float(values[:, 1].mean()),
                        improvedFrames=int((values[:, 1] < values[:, 0]).sum()),
                        returnError=float(values[:, 2].mean()),
                        worstReturnFrame=int(values[:, 2].argmax()),
                        worstReturnError=float(values[:, 2].max()))
    print(name, result[name])
    np.savetxt(root / (name + '.csv'), values, delimiter=',', fmt='%.7f',
               header='inputError,predictedError,returnError', comments='')

(root / 'scores.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
