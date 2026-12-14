"""Measure actual Player shoe surfaces against the visible road and terrain."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
from tempfile import mkdtemp
from zipfile import ZipFile

import numpy as np

SIDES = ('Left', 'Right')
XZ = [0, 2]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def mm(v):
    return np.linalg.norm(v, axis=-1) * 1000


def read_boots(pack, actor, faces, mesh, origin):
    with ZipFile(pack) as z:
        a, = (a for a in json.loads(z.read('project.director'))['actors'] if a['id'] == actor)
        key = a['asset'].split(':')[-1]
        g = z.read('Models/' + key + '.glb')
    require(digest(g) == key, '演员文件与资产摘要不一致')
    magic, version, size, length, tag = struct.unpack_from('<4sIII4s', g)
    require((magic, version, size, tag) == (b'glTF', 2, len(g), b'JSON'), 'GLB 文件头不符')
    d = json.loads(g[20:20+length])
    node, = (x for x in d['nodes'] if 'skin' in x and 'mesh' in x)
    names = np.array([d['nodes'][j]['name'] for j in d['skins'][node['skin']]['joints']])
    primitive, = d['meshes'][node['mesh']]['primitives']

    def read(index):
        a = d['accessors'][index]
        v = d['bufferViews'][a['bufferView']]
        require('sparse' not in a and v.get('buffer', 0) == 0, '仅支持内嵌连续数据')
        dt = np.dtype({5121:'u1', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[a['componentType']])
        width = {'SCALAR':1, 'VEC3':3, 'VEC4':4}[a['type']]
        start = 28 + length + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.ndarray((a['count'], width), dt, g, start, (v.get('byteStride', dt.itemsize*width), dt.itemsize))

    attrs = primitive['attributes']
    positions = read(attrs['POSITION'])
    ids = read(attrs['JOINTS_0'])
    weights = read(attrs['WEIGHTS_0'])
    require(np.all((weights > 0).sum(1) == 1) and 'JOINTS_1' not in attrs, '需要单骨绑定的排练演员')
    bones = names[ids[np.arange(len(ids)), weights.argmax(axis=1)]]
    indices = read(primitive['indices']).reshape(-1, 3)
    require(np.array_equal(np.sort(indices, 1), np.sort(faces, 1)), '播放器索引与演员 GLB 三角面不匹配')
    bind_error = mm(positions + [origin[0], 0, origin[2]] - mesh[0]).max()
    require(bind_error < .1, '播放器首帧顶点与 GLB 绑定位置不匹配')
    boots = {}
    for side in SIDES:
        selected = np.isin(bones, [side+'Foot', side+'Toes'])
        vertices = np.flatnonzero(selected)
        touched = selected[faces].any(1)
        require(len(vertices) and selected[faces[touched]].all(), '未识别到独立脚掌 ' + side)
        boots[side] = vertices, np.flatnonzero(touched), np.searchsorted(vertices, faces[touched])
    return boots, dict(glb=key, bindErrorMM=bind_error)


def cross(a, b):
    return a[..., 0]*b[..., 1] - a[..., 1]*b[..., 0]


def under(points, triangles):
    """Vertical projection. Rows index points, columns index faces."""
    a, b, c = triangles.transpose(1, 0, 2)
    e1, e2 = (b-a)[:, XZ], (c-a)[:, XZ]
    rel = points[:, None, XZ] - a[:, XZ]
    det = cross(e1, e2)
    valid = abs(det) > 1.e-14
    denominator = np.where(valid, det, 1.)
    u, v = cross(rel, e2)/denominator, cross(e1, rel)/denominator
    inside = valid & (u >= -1.e-9) & (v >= -1.e-9) & (u+v <= 1+1.e-9)
    y = a[:, 1] + u*(b-a)[:, 1] + v*(c-a)[:, 1]
    return np.where(inside, points[:, 1, None]-y, np.inf)


class Surface:
    def __init__(self, grounds):
        self.refs = [(name, i) for name, triangles in grounds.items() for i in range(len(triangles))]
        self.tris = np.concatenate(list(grounds.values()))
        self.lo = self.tris[:, :, XZ].min(1)
        self.hi = self.tris[:, :, XZ].max(1)

    def local(self, points):
        p = points[:, XZ]
        hit = ((p.max(0)+1e-9 >= self.lo) & (p.min(0)-1e-9 <= self.hi)).all(1)
        idx = np.flatnonzero(hit)
        return idx, self.tris[idx]


def load(play, plan_file, take_file, pack=None):
    raw = take_file.read_bytes()
    plan = json.loads(plan_file.read_bytes())
    take = json.loads(raw)
    require(plan['source'] == digest(raw), '原作与计划摘要不一致')
    r = json.loads(play.with_suffix('.json').read_bytes())
    names, who = plan['names'], plan['actor']
    parts = r['parts']
    count = len(names) + sum(p['count'] for p in parts)
    require(r['frames'] == plan['duration'] == len(take['frames']) and take['fps'] == plan['fps'], '帧数或帧率不符')
    f = np.fromfile(play.with_suffix('.bin'), dtype='<f4').reshape(r['frames'], count, 3)
    require(np.isfinite(f).all(), '实采数据含无效坐标')
    joints = f[:, :len(names)].astype(float)
    target = np.array(plan['joints']).reshape(joints.shape)
    sdk = np.array([[actor['joints'][name] for name in names] for frame in take['frames']
                    for actor in frame['actors'] if actor['id'] == who])
    require(mm(sdk-target).max() < .001, '计划骨点未对应原作')
    require(mm(joints-target).max() < .1, '回采骨点不匹配')
    metadata = take['metadata']
    surfaces = {g['id']:g['triangles'] for g in metadata['port']['geometry']}
    grounds = {}
    offset = len(names)
    for p in parts:
        mesh = f[:, offset:offset+p['count']]
        offset += p['count']
        faces = np.array(p['triangles']).reshape(-1, 3)
        require(faces.min() >= 0 and faces.max() < p['count'], '面索引越界')
        if p['id'] == who:
            actor_mesh = mesh
            boots, info = read_boots(pack or play.with_suffix('.directorpack'), who, faces, mesh, target[0, names.index('Pelvis')])
        if p['id'] in surfaces:
            require(len(faces) == surfaces[p['id']] and np.all(mesh == mesh[0]), '地面三角形数量不符或地面会运动')
            grounds[p['id']] = mesh[0, faces].astype(float)
    require(grounds and grounds.keys() == surfaces.keys(), '地面数据不完整')
    rig = take['systems']['actors']['tracks'][who]['rig']
    supports = metadata['grade']['supports']
    info.update(source=plan['source'], frames=len(f), fps=plan['fps'], actor=who, groundFaces=surfaces,
                rigMM={k:1000*rig[k] for k in ('heel','toe')}, jointErrorMM=mm(joints-target).max())
    return info, names, joints, target, actor_mesh, boots, Surface(grounds), supports


def exact(pts, vi, fi, faces, g, clearance):
    """Min Y gap over projected triangle overlaps, including crossings without a vertex inside."""
    best = np.inf
    result = None

    def record(distance, point, face, ground, kind, vertex=None):
        nonlocal best, result
        if distance < best:
            best = distance
            result = dict(gapMM=distance*1000, shoeXYZ=point.tolist(), shoeFace=int(fi[face]),
                          floorFace=int(ground), kind=kind, vertex=vertex)

    # Overlap vertices consist of either source triangle's corners or crossings.
    if np.isfinite(clearance).any():
        v, t = np.unravel_index(clearance.argmin(), clearance.shape)
        record(clearance[v, t], pts[v], np.nonzero((faces == v).any(1))[0][0], t, 'shoe', int(vi[v]))
    shoe = pts[faces]
    reverse = under(g.reshape(-1, 3), shoe)
    reverse[~np.isfinite(reverse)] = -np.inf
    if np.isfinite(reverse).any():
        k, f = np.unravel_index(reverse.argmax(), reverse.shape)
        source = g.reshape(-1, 3)[k]
        record(-reverse[k, f], source-[0., reverse[k, f], 0.], f, k//3, 'floor')

    def segments(tris):
        return tris.reshape(-1, 3), (np.roll(tris, -1, axis=1)-tris).reshape(-1, 3)

    a, b = segments(shoe)
    c, d = segments(g)
    x, y = b[:, None, XZ], d[:, XZ]
    delta = c[:, XZ]-a[:, None, XZ]
    det = cross(x, y)
    valid = abs(det) > 1.e-14
    den = np.where(valid, det, 1.)
    s, t = cross(delta, y)/den, cross(delta, x)/den
    rows, cols = np.nonzero(valid & (s >= 0.) & (t >= 0.) & (s <= 1.) & (t <= 1.))
    if len(rows):
        step = s[rows, cols]
        diff = a[rows, 1]+step*b[rows, 1]-c[cols, 1]-t[rows, cols]*d[cols, 1]
        k = diff.argmin()
        i, j = rows[k], cols[k]
        record(diff[k], a[i]+step[k]*b[i], i//3, j//3, 'edge')
    return result


def foot_row(tick, pts, boot, js, goal, rig, surface, window, first):
    vi, fi, faces = boot
    points = np.concatenate((pts, js, goal))
    idx, tri = surface.local(points)
    up = abs(cross((tri[:, 1]-tri[:, 0])[:, XZ], (tri[:, 2]-tri[:, 0])[:, XZ])) > 1.e-14
    idx, tri = idx[up], tri[up]
    gap = under(points, tri)
    require(len(tri) and np.isfinite(gap).any(1).all(), f'F{tick} 存在未采到地面的脚点')
    n = len(vi)
    vgap = gap[:n].min(1)*1000
    hits = {}
    for name in dict.fromkeys(surface.refs[i][0] for i in idx):
        which = np.array([surface.refs[i][0] == name for i in idx])
        result = exact(pts, vi, fi, faces, tri[which], gap[:n, which])
        if result is not None:
            result['floorFace'] = surface.refs[idx[which][result['floorFace']]][1]
            hits[name] = result
    ground = min(hits, key=lambda s:hits[s]['gapMM'])
    hit = hits[ground]
    contact = np.array(hit['shoeXYZ'])
    axis = js[1]-js[0]
    fraction = (contact-js[0]) @ axis / (axis@axis)
    base = js[0]+axis*fraction
    below = (base[1]-contact[1])*1000
    lowest = pts[:, 1].argmin()
    row = dict(tick=tick, support=window is not None, floor=ground, gapMM=hit['gapMM'], byFloor=hits,
               lowestVertex=int(vi[lowest]), lowestGapMM=vgap[lowest], minVertexGapMM=vgap.min(),
               axisFraction=fraction, downwardMM=below, availableMM=below+hit['gapMM'])
    for i, key in enumerate(('heel','toe')):
        row[key] = dict(jointXYZ=js[i].tolist(), targetXYZ=goal[i].tolist(),
                        targetErrorMM=mm(js[i]-goal[i]), signedGapMM=gap[n+i].min()*1000-rig[key],
                        targetGapMM=gap[n+i+2].min()*1000-rig[key])
    if window is not None:
        if tick == window['start']:
            # Freeze the same low vertices throughout support, even if the minimum changes.
            first.update(pts=pts.copy(), js=js.copy(), goal=goal.copy(), band=vgap <= vgap.min()+.5)
        band = first['band']
        drift = (pts-first['pts'])[band][:, XZ]
        row['bandDriftMM'] = mm(drift.mean(0))
        row['maxDriftMM'] = mm(drift).max()
        row['bandVertices'] = vi[band].tolist()
        for i, key in enumerate(('heel','toe')):
            row[key]['driftMM'] = mm((js[i]-first['js'][i])[XZ])
            row[key]['targetDriftMM'] = mm((goal[i]-first['goal'][i])[XZ])
    return row


def summarize(rows):
    def at(key, op):
        selected = op(rows, key=lambda r:r[key])
        return dict(mm=selected[key], tick=selected['tick'], side=selected['side'])

    return dict(samples=len(rows), minGap=at('gapMM', min), maxGap=at('gapMM', max),
                belowOneMM=int(sum(r['gapMM'] < -1 for r in rows)),
                maxExtraMM=max(r['minVertexGapMM']-r['gapMM'] for r in rows),
                maxTargetErrorMM=max(r[name]['targetErrorMM'] for r in rows for name in ('heel','toe')),
                **(dict(maxDrift=at('maxDriftMM', max), maxCentroidDrift=at('bandDriftMM', max),
                        maxJointDriftMM=max(r[name]['driftMM'] for r in rows for name in ('heel','toe')),
                        maxTargetDriftMM=max(r[name]['targetDriftMM'] for r in rows for name in ('heel','toe')),
                        maxTargetGapMM=max(abs(r[name]['targetGapMM']) for r in rows for name in ('heel','toe')),
                        maxJointGapMM=max(abs(r[name]['signedGapMM']) for r in rows for name in ('heel','toe')))
                    if all(r['support'] for r in rows) else {}))


def measure(play, plan, take, pack=None):
    report, names, joints, target, actor, boots, surface, windows = load(play, plan, take, pack)
    rows = []
    report['boots'] = {}
    by_tick = {}
    for w in windows:
        require(w['side'] in SIDES and 0 <= w['start'] <= w['end'] < len(actor), '承重窗不合法')
        for t in range(w['start'], w['end']+1):
            key = (w['side'], t)
            require(key not in by_tick, '同一只脚承重窗重叠')
            by_tick[key] = w
    for side in SIDES:
        boot = boots[side]
        report['boots'][side] = dict(vertices=len(boot[0]), faces=len(boot[1]))
        ji = [names.index(side+'Foot'), names.index(side+'Toes')]
        first = {}
        for tick, frame in enumerate(actor):
            row = foot_row(tick, frame[boot[0]].astype(float), boot, joints[tick, ji], target[tick, ji],
                           report['rigMM'], surface, by_tick.get((side, tick)), first)
            rows.append(dict(side=side, **row))
    rows.sort(key=lambda r:(r['tick'], r['side']))
    report['all'] = summarize(rows)
    report['support'] = summarize([r for r in rows if r['support']])
    swing = [r for r in rows if not r['support']]
    if swing:
        report['swing'] = summarize(swing)
    report['windows'] = [{**w, **summarize([r for r in rows if
                          r['side'] == w['side'] and w['start'] <= r['tick'] <= w['end']])} for w in windows]
    return report, rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('play', type=Path, help='回采路径前缀，不含扩展名')
    parser.add_argument('plan', type=Path)
    parser.add_argument('take', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--pack', type=Path, help='默认使用回采同名 directorpack')
    args = parser.parse_args()
    report, rows = measure(args.play, args.plan, args.take, args.pack)
    args.output.mkdir(exist_ok=True, parents=True)
    payloads = {name: json.dumps(obj, allow_nan=False, indent=2 if name == 'summary' else None)
                for name, obj in [('summary', report), ('frames', rows)]}
    folder = Path(mkdtemp(dir=args.output, prefix='check-'))
    print(folder)
    for name, payload in payloads.items():
        with (folder/(name+'.json')).open('x', encoding='utf-8') as fp:
            fp.write(payload)
    print(json.dumps(report['support'], indent=2))
    print(json.dumps(report.get('swing'), indent=2))


if __name__ == '__main__':
    main()
