"""Only rectangular, centre-origin, axis-aligned rehearsal meshes are eligible."""
from collections import Counter
import numpy as np


def need(ok, message):
    if not ok:
        raise ValueError(message)


def half_extents(vertices, faces, size):
    points = np.asarray(vertices, dtype=float)
    faces = np.asarray(faces)
    nominal = np.asarray(size, dtype=float)
    need(points.ndim == 2 and points.shape[1] == 3 and len(points) >= 8 and
         np.isfinite(points).all(), '箱顶点无效')
    need(faces.shape == (12, 3) and faces.dtype.kind in 'ui' and
         faces.min() >= 0 and faces.max() < len(points), '需要十二个有效三角面')
    need(nominal.shape == (3,) and np.isfinite(nominal).all() and
         (nominal > 0).all(), '标称尺寸无效')
    need(len(np.unique(faces)) == len(points), '箱子存在未用顶点')
    half = points.max(axis=0)
    need((half > 0).all() and np.equal(abs(points), half).all(),
         '箱子未居中、未对齐或含非角点')
    # BoxGeometry stores each signed half-axis as binary32. Require that
    # exact representation, rather than tolerating nearby unrelated sizes.
    expected = np.float32(nominal * .5).astype(float)
    need(np.array_equal(half, expected), '与声明半轴的浮点表示不一致')
    welded, index = np.unique(points, axis=0, return_inverse=True)
    need(len(welded) == 8, '缺少箱角')
    sides, edges = Counter(), Counter()
    for ids in index.reshape(-1)[faces]:
        tri = welded[ids]
        fixed = np.flatnonzero(np.all(tri == tri[0], axis=0))
        need(len(fixed) == 1 and len(set(ids)) == 3, '无效箱面')
        axis = int(fixed[0])
        sides[axis, int(np.sign(tri[0, axis]))] += 1
        norm = np.cross(tri[1]-tri[0], tri[2]-tri[0])
        need(norm[axis] * tri[0, axis] > 0, '箱面绕序或面积错误')
        for i in range(3):
            edges[int(ids[i]), int(ids[(i+1) % 3])] += 1
    need(len(sides) == 6 and set(sides.values()) == {2}, '六个矩形不完整')
    need(len(edges) == 36 and all(edges[b, a] == 1 for a, b in edges), '表面不闭合')
    return half


def check_box(glb, size):
    doc = glb.doc
    node, = doc['nodes']
    need(len(doc['meshes']) == 1 and len(doc['meshes'][0].get('primitives', [])) == 1 and
         doc['meshes'][0]['primitives'][0] == glb.primitive, '只支持单网格和单个图元')
    need(node.get('mesh') == 0 and
         set(node) <= {'mesh', 'name'} and not doc.get('animations') and
         not doc.get('skins') and glb.primitive.get('mode', 4) == 4 and
         'targets' not in glb.primitive, '需要无节点变换的单个静态网格')
    return half_extents(glb.vertices, glb.faces, size)
