"""Summarize raw sweep/terrain CSVs while preserving each miss and mismatch.
Use prefixes of fresh probes files, e.g. exchange-metrics.py runs/a.json runs/b.json report.json."""
import csv
import json
import math
from pathlib import Path
import statistics
import sys

unity, ue, out = map(Path, sys.argv[1:])
profile = json.loads(unity.read_text(encoding='utf-8'))
assert profile == json.loads(ue.read_text(encoding='utf-8'))
result = dict(worldId=profile['worldId'], minWidth=profile['minWidth'], minHeadroom=profile['minHeadroom'])


def rows(path, ext):
    with path.with_suffix(ext).open(encoding='utf-8-sig', newline='') as file:
        return list(csv.DictReader(file))


def stats(values):
    v = sorted(map(abs, values))
    assert v and all(math.isfinite(x) for x in v)
    return dict(n=len(v), mean=statistics.mean(v), p95=v[math.ceil(.95*len(v))-1], maximum=max(v))


def terrain(path, ext, field):
    data = rows(path, ext)
    assert len(data) == len(profile['grid'])
    values = []
    for p, row in zip(profile['grid'], data):
        assert max(abs(float(row[k])-p[k]) for k in ['x', 'z']) < .0001
        values.append(float(row[field]))
    return values


a = terrain(unity, '.unity-terrain.csv', 'mesh_y')
b = terrain(ue, '.ue-terrain.csv', 'simple_y')
c = terrain(ue, '.ue-terrain.csv', 'complex_y')
result['terrainErrorsMetres'] = {
    'unityToSDK': stats(y-p['y'] for y, p in zip(a, profile['grid'])),
    'ueToSDK': stats(y-p['y'] for y, p in zip(b, profile['grid'])),
    'unityToUE': stats(x-y for x, y in zip(a, b)),
    'ueSimpleToComplex': stats(x-y for x, y in zip(b, c)),
}
for engine, prefix in [('unity', unity), ('ue', ue)]:
    actors = rows(prefix, '.'+engine+'-actors.csv')
    ids = {r['id'] for r in actors}
    assert len(actors) == len(ids)
    tests = rows(prefix, '.'+engine+'-sweep.csv')
    report = result[engine] = dict(items=len(ids), selected=sum(int(r['selected']) for r in actors),
                                   markers=[r['id'] for r in actors if r['kind'] == 'marker'])
    if engine=='ue':
        if ue.with_suffix('.ue-selection.csv').exists():
            explicit=rows(ue,'.ue-selection.csv')
            assert {r['id'] for r in explicit}==ids
            report['afterReloadSelection']=sum(int(r['selected']) for r in explicit)
        if ue.with_suffix('.ue-pick.csv').exists():
            pick=rows(ue,'.ue-pick.csv')
            blocking=[r for r in pick if r['collision']!='none']
            passive=[r for r in pick if r['collision']=='none']
            report['meshPicks']=dict(expected=len(blocking),hits=sum(r['hit']==r['id'] for r in blocking),
                misses=[r['id'] for r in blocking if r['hit']!=r['id']],passive=len(passive),
                unexpected=[r['id'] for r in passive if r['hit']])
    for mode in sorted({r.get('mode', 'mesh') for r in tests}):
        data = report[mode] = {}
        for trial in profile['tests']:
            group = [r for r in tests if r['test']==trial['name'] and r.get('mode', 'mesh')==mode]
            assert [int(r['sample']) for r in group] == list(range(len(profile['points'])))
            hits = [int(r['sample']) for r in group if r['hit']]
            data[trial['name']] = dict(blocked=hits, sdkAgrees=trial['sdkPass']==(not hits))
            if trial['name']!='body':
                continue
            data['heightErrorMetres'] = stats(float(r['floor'])-p['y'] for r,p in zip(group, profile['points']))
            # A centre-line probe at mid torso height does not replace a capsule sweep.
            def measure(r):
                left, right, head = (float(r[k] or 'nan') for k in ['left', 'right', 'head'])
                if all(math.isfinite(x) for x in [left,right,head]):
                    return dict(sample=int(r['sample']), chord=left+right,
                                centeredDiameter=2*min(left,right), overhead=head)
            gaps=[v for r in group if (v:=measure(r))]
            data['limitedByWidth'] = min(gaps, key=lambda r:r['centeredDiameter'])
            data['limitedByHeight'] = min(gaps, key=lambda r:r['overhead'])

controller=rows(unity, '.unity-controller.csv')
for test in profile['tests']:
    for reverse in [0, 1]:
        values=[float(r['error']) for r in controller if r['test']==test['name'] and int(r['reverse'])==reverse]
        assert len(values) == len(profile['points'])-1
        result['unity'][test['name']+('Back' if reverse else 'Forward')]=dict(maxHorizontalError=max(values))
with out.open('x',encoding='utf-8') as file:
    json.dump(result, file, indent=2, ensure_ascii=False, allow_nan=False)
print(json.dumps(result,ensure_ascii=False))
