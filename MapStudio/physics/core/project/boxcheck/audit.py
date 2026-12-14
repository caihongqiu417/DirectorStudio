"""Check captured actor surfaces against an oriented, triangulated crate."""
import argparse
import json
from pathlib import Path
import struct
import sys
from tempfile import mkdtemp
from zipfile import ZipFile

import numpy as np

from geometry import fit_box, measure_local, nearest_box, raw_intersections, inset_depth, signed

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'solecheck'))
import check as sole
from check import digest, mm, require


def group_faces(pack, glb, faces, boots):
    # sole.load already checked the GLB digest, full bind pose, indices and
    # single-bone skin weights. Read the active bone for every triangle.
    with ZipFile(pack) as z:
        raw = z.read('Models/'+glb+'.glb')
    size = struct.unpack_from('<I', raw, 12)[0]
    d = json.loads(raw[20:20+size])
    node, = [x for x in d['nodes'] if 'skin' in x and 'mesh' in x]
    joints = [d['nodes'][k]['name'] for k in d['skins'][node['skin']]['joints']]
    primitive, = d['meshes'][node['mesh']]['primitives']

    def vec4(key):
        a = d['accessors'][primitive['attributes'][key]]
        v = d['bufferViews'][a['bufferView']]
        require(a['type']=='VEC4', '需要四项关节和权重')
        kind = np.dtype({5121:'u1', 5123:'<u2', 5126:'<f4'}[a['componentType']])
        offset = 28+size+v.get('byteOffset', 0)+a.get('byteOffset', 0)
        return np.ndarray((a['count'], 4), kind, raw, offset, (v.get('byteStride', 4*kind.itemsize), kind.itemsize))

    ids, weights = vec4('JOINTS_0'), vec4('WEIGHTS_0')
    active = ids[np.arange(len(ids)), weights.argmax(1)]
    bones = np.array([joints[k] for k in active])
    for side, (vi, _, _) in boots.items():
        bones[bones==side+'Toes'] = side+'Foot'
        require(np.array_equal(np.flatnonzero(bones==side+'Foot'), vi), '鞋网格归属不符')
    names, indices = np.unique(bones, return_inverse=True)
    require((indices[faces] == indices[faces[:, 0:1]]).all(), '不支持混合归属的三角面')
    return names.tolist(), indices[faces[:, 0]]


def geometry_data(play, n_names, actor, crate):
    parts = json.loads(play.with_suffix('.json').read_bytes())['parts']
    count = n_names+sum(p['count'] for p in parts)
    raw = np.memmap(play.with_suffix('.bin'), mode='r', dtype='<f4').reshape(-1, count, 3)
    found = {}
    cursor = n_names
    for part in parts:
        key = part['id']
        if key in (actor, crate):
            require(key not in found, '重复网格 ID')
            faces = np.array(part['triangles']).reshape(-1, 3)
            found[key] = raw[:, cursor:cursor+part['count']], faces
        cursor += part['count']
    return found[actor], found[crate]


def series(rows):
    peak = min(rows, key=lambda r:r['gapMM'])
    hit = [r for r in rows if r['gapMM'] < 0]
    windows = []
    for r in hit:
        t = r['tick']
        if windows and windows[-1][1]+1 == t:
            windows[-1][1] = t
        else:
            windows.append([t, t])
    return dict(intervals=windows, framesInside=len(hit), minGapMM=peak['gapMM'], tick=peak['tick'],
                face=peak['actorFace'], firstGapMM=hit[0]['gapMM'] if hit else None,
                lastGapMM=hit[-1]['gapMM'] if hit else None,
                rawCrossings=sum(r['pairs'] for r in rows))


def analyse_frame(tick, actor, box, af, bf, size, groups, names, joints, joint_names):
    centre, basis, half, error = fit_box(box, bf, size)
    points = (actor-centre) @ basis.T
    local = points[af]
    values, witness, max_vertex = measure_local(local, half, groups)
    chords = raw_intersections(actor[af], box[bf])
    crossings = {x[0] for x in chords}
    predicted = set(np.flatnonzero((values < 0) & (max_vertex > 0)).tolist())
    group_rows = {}
    vertex_gap = signed(points, half)
    for i, name in enumerate(names):
        idx = np.flatnonzero(groups == i)
        k = int(idx[values[idx].argmin()])
        p = witness[k]
        result = dict(tick=tick, actorFace=k, gapMM=1000*values[k],
                      vertexGapMM=1000*vertex_gap[af[idx]].min(),
                      insideFaces=int((values[idx] < 0).sum()),
                      pairs=sum(groups[ai].item()==i for ai, *_ in chords))
        if values[k] < .020 or name.endswith(('Shin','Foot','Thigh')):
            pt = centre+p @ basis
            result.update(actorXYZ=pt.tolist(), boxXYZ=(centre+nearest_box(p, half) @ basis).tolist(),
                          vertexIds=af[k].tolist())
            distances = mm(pt-joints)
            result.update(nearestJoint=joint_names[distances.argmin()], jointDistanceMM=distances.min())
        if values[k] < 0:
            result['rawDepthMM'] = inset_depth(actor[af[k]], box[bf])*1000
        group_rows[name] = result
    name = min(group_rows, key=lambda key:group_rows[key]['gapMM'])
    nearest = dict(group_rows[name], bone=name, pairs=len(chords))
    return dict(tick=tick, centreXYZ=centre.tolist(), measuredSizeMM=sorted(half*2000),
                fitMM=error*1000, nearest=nearest, bones=group_rows,
                crossingDisagreement=sorted(crossings.symmetric_difference(predicted)),
                rawChords=[[ai, bi, a.tolist(), b.tolist()] for ai, bi, a, b in chords])


def verify_inputs(build, play, row, saved, source):
    key = row['label']
    require(Path(key).name == key, '不接受目录作为镜头名')
    require(digest(source.read_bytes()) == row['digest'], '镜头摘要不符')
    for folder, ext, expected in [(build, '.plan.json', row['plan']), (build, '.directorpack', row['pack']),
                                  (play, '.directorpack', saved['saved']), (play, '.bin', saved['geometry'])]:
        require(digest((folder/(key+ext)).read_bytes())==expected, ext+' 摘要不符')


def audit_case(build, play, row, saved, source):
    label = row['label']
    verify_inputs(build, play, row, saved, source)
    prefix = play/label
    plan = build/(label+'.plan.json')
    info, joint_names, joints, _, _, boots, _, _ = sole.load(prefix, plan, source)
    take = json.loads(source.read_bytes())
    extras = take['metadata']['port']['extras']
    crate, actor = extras['crate'], info['actor']
    require(extras['actor']==actor, '演员与计划不匹配')
    scene = take['systems']['scene']['scene']
    body, = (b for b in scene['bodies'] if b['id']==crate)
    proxy, = body['proxies']
    require(proxy['kind']=='box' and body['scale']==[1,1,1], '需要单个无缩放的盒子')
    (mesh, af), (box, bf) = geometry_data(prefix, len(joint_names), actor, crate)
    names, group = group_faces(prefix.with_suffix('.directorpack'), info['glb'], af, boots)
    rows = [analyse_frame(t, a.astype(float), b.astype(float), af, bf, proxy['size'], group, names, joints[t], joint_names)
            for t, (a, b) in enumerate(zip(mesh, box))]
    centres = np.array([r['centreXYZ'] for r in rows])
    movement = mm(centres-centres[0])
    errors = [abs(v['rawDepthMM'] + v['gapMM']) for r in rows for v in r['bones'].values() if 'rawDepthMM' in v]
    info.update(label=label, actor=actor, box=crate, units='mm', boxSizeMM=(np.array(proxy['size'])*1000).tolist(),
                boxResidualMM=max(r['fitMM'] for r in rows),
                rawInsetDisagreementMM=max(errors, default=0),
                differentCrossingFaces=sum(len(r['crossingDisagreement']) for r in rows),
                solverHz=take['systems']['rigid']['hz'], vertexCount=mesh.shape[1], faces=len(af),
                targetOffset=take['metadata'].get('portGuard',{}).get('offset'),
                boxPeakMM=movement.max(), boxPeakTick=int(movement.argmax()), boxEndMM=movement[-1],
                horizontalEndMM=mm((centres[-1]-centres[0])[[0,2]]),
                actorSummary=series([r['nearest'] for r in rows]),
                bones={name:series([r['bones'][name] for r in rows]) for name in names})
    return info, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('core', 'play', 'build', 'output'):
        parser.add_argument(key, type=Path)
    parser.add_argument('--labels', nargs='+')
    args = parser.parse_args()
    run = json.loads((args.play/'run.json').read_bytes())
    require(run['build']==args.build.name, '回采目录未对应构建')
    sources = json.loads((args.build/'report.json').read_bytes())
    cases = args.labels or [s['label'] for s in sources]
    args.output.mkdir(parents=True, exist_ok=True)
    output = Path(mkdtemp(prefix='audit-', dir=args.output))
    print(output)
    summary = {}
    for label in cases:
        row, = (p for p in sources if p['label']==label)
        saved, = (p for p in run['reports'] if p['label']==label)
        source = (args.core/row['file']).resolve()
        require(source.is_relative_to(args.core.resolve()), '镜头超出取证目录')
        info, rows = audit_case(args.build, args.play, row, saved, source)
        summary[label] = info
        print(label, info['actorSummary'], 'fitMM', info['boxResidualMM'],
              'rawInsetDiffMM', info['rawInsetDisagreementMM'], 'crossingDiff', info['differentCrossingFaces'])
        with (output/(label+'.json')).open('x', encoding='utf-8') as fp:
            json.dump(rows, fp, allow_nan=False, separators=(',', ':'))
    with (output/'summary.json').open('x', encoding='utf-8') as fp:
        json.dump(summary, fp, allow_nan=False, indent=2)


if __name__ == '__main__':
    main()
