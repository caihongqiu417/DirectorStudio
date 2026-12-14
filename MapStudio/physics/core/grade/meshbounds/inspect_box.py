"""Run the existing independent audit with one checked geometry source."""
import os
from pathlib import Path
import sys
from types import FunctionType
from hashlib import sha256
from tempfile import mkdtemp

for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS',
            'NUMEXPR_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS', 'UV_THREADPOOL_SIZE'):
    os.environ[key] = '1'
import numpy as np
from bounds import need, check_box

tool = Path(__file__).resolve().parents[2] / 'project' / 'bedcheck'
sys.path.insert(0, str(tool))
import run as bed
from audit_feedback import check_surface
from geometry import raw_intersections, measure_local


def scoped(fn, **replacements):
    """Inject a callback into a private copy, leaving module globals intact."""
    need(replacements.keys() <= set(fn.__code__.co_names), '复查工具接口已变化')
    return FunctionType(fn.__code__, dict(fn.__globals__, **replacements),
                        fn.__name__, fn.__defaults__, fn.__closure__)


def audit(take, out):
    folder = None
    metrics = dict(samples=0, nominalMismatch=[], visibleMismatch=[], peakDeltaMM=0.,
                   nominalMinMM=None, visibleMinMM=None)
    nominal = None
    half = None
    current = {}

    def directory(**kwargs):
        nonlocal folder
        folder = Path(mkdtemp(**kwargs))
        return str(folder)

    def load(path, *args):
        nonlocal nominal, half
        bundle = bed.js(path, *args)
        data = bundle['data']
        crate = bed.GLB(data['box'])
        nominal = np.asarray(data['frames'][0]['box']['size'], dtype=float)
        half = check_box(crate, nominal)
        need(all(np.array_equal(f['box']['size'], nominal) for f in data['frames']), '箱形逐帧变化')
        metrics.update(source=data['source'], proof=data['proof'], glb=sha256(crate.raw).hexdigest(),
                       half=half.tolist(), nominalHalf=(nominal*.5).tolist(),
                       halfDeltaNM=((half-nominal*.5)*1.e9).tolist())
        return bundle

    def distances(tri, extent, group):
        need(np.array_equal(extent, half), '受检半轴不一致')
        actual = measure_local(tri, half, group)
        previous = measure_local(tri, nominal*.5, group)
        current.update(previous=previous, actual=actual)
        return actual

    def intersections(tri, box):
        pairs = raw_intersections(tri, box)
        current['raw'] = {int(p[0]) for p in pairs}
        return pairs

    call = scoped(check_surface, measure_local=distances, raw_intersections=intersections)

    def surface(skin, crate, vertices, pos, tick, step, time, size, detail):
        need(detail and np.array_equal(nominal, size), '需要完整面级复核')
        current.clear()
        result = call(skin, crate, vertices, pos, tick, step, time, 2*half, detail)
        metrics['samples'] += 1
        for name, version in (('nominal', 'previous'), ('visible', 'actual')):
            gaps, _, top = current[version]
            frames = set(np.flatnonzero((gaps < 0) & (top > 0)).tolist())
            diff = sorted(current['raw'] ^ frames)
            minimum = float(np.min(gaps)*1000)
            key = name+'MinMM'
            if metrics[key] is None or minimum < metrics[key]:
                metrics[key] = minimum
            if diff:
                metrics[name+'Mismatch'].append(dict(time=time, raw=len(current['raw']),
                    measured=len(frames), minMM=minimum,
                    faces=[dict(face=k, bone=str(skin.names[skin.group[k]]), raw=k in current['raw'],
                                minMM=gaps[k]*1.e3, topMM=top[k]*1.e3) for k in diff]))
        delta = abs(result['gapMM']-np.min(current['previous'][0])*1000)
        metrics['peakDeltaMM'] = max(metrics['peakDeltaMM'], float(delta))
        return result

    runner = scoped(bed.run, check_surface=surface)
    execute = scoped(bed.execute, js=load, run=runner, mkdtemp=directory)
    metrics['complete'] = False
    out.mkdir(exist_ok=True, parents=True)
    try:
        execute(take, out, 'bed')
        need(not metrics['visibleMismatch'], '使用实际半轴后仍有分歧')
        metrics['complete'] = True
    finally:
        if folder:
            bed.save(folder, 'bounds', metrics)
            print('checked', metrics, flush=True)
    return folder


if __name__ == '__main__':
    audit(Path(sys.argv[1]), Path(sys.argv[2]))
