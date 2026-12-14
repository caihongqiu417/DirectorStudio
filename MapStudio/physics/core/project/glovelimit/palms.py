"""Compare all four calibrated palm tracks against the pre-finger reference."""
import zipfile
import json
from audit import Path, sys, read, sha, save, need, validate


def compare(base, path, k):
    original, = base.glob('measure-*/' + k + '.measure.json')
    before = read(original)
    report = read(path / (k + '.audit.json'))
    validate(report)
    pack = base / (k + '.directorpack')
    need(sha(pack) == before['copy'] == report['copy'], 'wrong work')
    need(sha(base / (k + '.states.json')) == before['states'], 'wrong reference')
    with zipfile.ZipFile(pack) as z:
        cue, = json.loads(z.read('project.director'))['handoffs']
    receiver = before['order'].index([cue['receiver'], cue['receiverHand']])
    other = [i for i in range(4) if i != report['slot']]
    rows = []
    for old, row in zip(before['rows'], report['rows'], strict=True):
        need(old['tick'] == row['tick'] and old['geometry'] == row['source'], 'mismatched source')
        peak = max(abs(row[new][i] - grip[prior]) for i, grip in enumerate(old['hands'])
                   for new, prior in [('palmMm', 'padMm'), ('renderedMm', 'renderPadMm')])
        difference = max(abs(row['skinMm'][i] - old['hands'][i]['skinMm']) for i in other)
        need(peak < .01 and difference < .01, 'palm or unrelated hand regression')
        rows.append(dict(tick=row['tick'], receiverPadMm=row['palmMm'][receiver],
                         receiverSkinMm=row['skinMm'][receiver], padDifferenceMm=peak,
                         otherSkinDifferenceMm=difference))
    return dict(reference=sha(original), audit=sha(path / (k + '.audit.json')), order=before['order'],
                receiver=receiver, closest=min(rows, key=lambda r: r['receiverSkinMm']),
                maxPadMm=max(r['padDifferenceMm'] for r in rows),
                maxOtherMm=max(r['otherSkinDifferenceMm'] for r in rows), rows=rows)


if __name__ == '__main__':
    root, path = [Path(s).resolve(strict=True) for s in sys.argv[1:]]
    for k in '01':
        result = compare(root / 'holdhost/play-uqau3gyg', path, k)
        print(k, result['closest'], result['maxPadMm'], result['maxOtherMm'])
        save(path / (k + '.palms.json'), result)
