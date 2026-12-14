"""Distances in metres from complete triangles to a verified rectangular solid."""
from itertools import combinations, product
import numpy as np

CORNERS = np.array(list(product((-1, 1), repeat=3)), dtype=float)
PAIRS = np.array(list(combinations(range(6), 2))).T
TRIPLES = np.array(list(combinations(range(6), 3))).T


def unit(a):
    length = np.linalg.norm(a, axis=-1, keepdims=True)
    if not np.all(length > 1.e-12):
        raise ValueError('退化的箱体三角面')
    return a / length


def dot(a, b):
    return (a*b).sum(-1)


def fit_box(points, faces, size, tolerance=1.e-5):
    """Infer axes independently on each frame and verify all six rectangles."""
    if faces.shape != (12, 3):
        raise ValueError('需要十二个箱体三角面')
    a, b, c = points[faces].transpose(1, 0, 2)
    normals = unit(np.cross(b-a, c-a))
    groups = []
    for n in normals:
        for axis in groups:
            if abs(axis[0] @ n) > 1-1.e-7:
                axis.append(n if axis[0] @ n >= 0 else -n)
                break
        else:
            groups.append([n])
    if len(groups) != 3 or any(len(g) != 4 for g in groups):
        raise ValueError('箱体缺少三组平行面')
    u, _, vh = np.linalg.svd(np.array(groups).mean(1))
    basis = u @ vh
    low, high = (f(points @ basis.T, axis=0) for f in (np.min, np.max))
    centre = ((high+low)*.5) @ basis
    signs = np.sign((points-centre) @ basis.T)
    unique = np.unique(signs, axis=0)
    if not np.array_equal(unique, CORNERS):
        raise ValueError('无法确认八个实际角点')
    # Average the measured corners, ignoring any duplicated seam vertices.
    corners = np.array([points[(signs == s).all(1)].mean(0) for s in CORNERS])
    centre = corners.mean(0)
    u, _, vh = np.linalg.svd(CORNERS.T @ corners)
    basis = u @ vh
    half = abs((corners-centre) @ basis.T).mean(0)
    error = np.linalg.norm(points-(centre+(signs*half) @ basis), axis=1).max()
    if error > tolerance or np.max(abs(np.sort(half*2)-np.sort(size))) > tolerance:
        raise ValueError('实测网格与长方体或声明尺寸不符')
    # Each side must contain two triangles sharing a diagonal, not just a side.
    rects = {}
    for tri in signs[faces]:
        dim, = np.flatnonzero((tri == tri[0]).all(0))
        corners = set(map(tuple, tri))
        if len(corners) != 3:
            raise ValueError('无效的箱体三角面')
        rects.setdefault((dim, tri[0, dim]), []).append(corners)
    if len(rects) != 6:
        raise ValueError('箱体缺面')
    for pair in rects.values():
        left, right = pair
        p, q = left & right
        if np.count_nonzero(np.array(p) != q) != 2:
            raise ValueError('箱体三角面未覆盖完整矩形')
    return centre, basis, half, error


def signed(points, half):
    dist = np.abs(points)-half
    return np.linalg.norm(np.maximum(0., dist), axis=-1)+np.minimum(0., dist.max(-1))


def inside(tri, half):
    """Minimise the maximum of six signed plane distances on each triangle.

    This is exact for points inside the solid. A minimum occurs at a triangle
    vertex, on an edge where two planes tie, or where three planes tie inside.
    """
    planes = np.concatenate((tri-half, -tri-half), axis=-1)
    rows = np.arange(len(tri))
    values = planes.max(2)
    which = values.argmin(1)
    best = values[rows, which]
    witness = tri[rows, which].copy()

    def update(points, ok):
        distances = np.where(ok, (abs(points)-half).max(-1), np.inf)
        j = distances.argmin(1)
        improve = distances[rows, j] < best
        best[improve] = distances[rows, j][improve]
        witness[improve] = points[rows, j][improve]

    i, j = PAIRS
    start = planes[:, :, i]-planes[:, :, j]
    delta = np.roll(start, -1, axis=1)-start
    t = np.divide(-start, delta, out=np.full_like(start, -1.), where=abs(delta)>1.e-15)
    edge_points = tri[:, :, None]+t[..., None]*(np.roll(tri, -1, axis=1)-tri)[:, :, None]
    update(edge_points.reshape(len(tri), -1, 3), ((t >= 0.) & (t <= 1.)).reshape(len(tri), -1))

    i, j, k = TRIPLES
    a, b, c = planes.transpose(1, 0, 2)
    d, e = b-a, c-a
    aa, ab = d[:, i]-d[:, j], e[:, i]-e[:, j]
    ba, bb = d[:, i]-d[:, k], e[:, i]-e[:, k]
    u, v = a[:, j]-a[:, i], a[:, k]-a[:, i]
    det = aa*bb-ab*ba
    good = abs(det) > 1.e-18
    det = np.where(good, det, 1.)
    x, y = (u*bb-v*ab)/det, (v*aa-u*ba)/det
    p, q, r = tri.transpose(1, 0, 2)
    point = p[:, None]+x[..., None]*(q-p)[:, None]+y[..., None]*(r-p)[:, None]
    update(point, good & (x >= 0.) & (y >= 0.) & (x+y <= 1.))
    return best, witness


def outside(tri, half):
    """Euclidean separation for disjoint triangles, including edge minima."""
    # Partition each edge at all supporting planes of the box. The squared
    # distance on each resulting interval is a quadratic in the edge parameter.
    a = tri.reshape(-1, 3)
    d = np.roll(tri, -1, axis=1).reshape(-1, 3)-a
    den = np.where(abs(d)>1.e-15, d, 1.)
    t = np.concatenate((np.zeros((len(a), 1)), np.ones((len(a), 1)),
                        (-half-a)/den, (half-a)/den), axis=1)
    t = np.sort(np.clip(t, 0., 1.), axis=1)
    lo, hi = t[:, :-1], t[:, 1:]
    mid = a[:, None]+((lo+hi)*.5)[..., None]*d[:, None]
    step = d[:, None]*(abs(mid)>half)
    norm = dot(step, step)
    parameter = dot(np.clip(mid, -half, half)-a[:, None], step)/np.where(norm > 0., norm, 1.)
    points = (a[:, None]+np.clip(parameter, lo, hi)[..., None]*d[:, None]).reshape(len(tri), -1, 3)
    dist = np.linalg.norm(np.maximum(abs(points)-half, 0.), axis=2)
    rows = np.arange(len(tri))
    j = dist.argmin(1)
    best, witness = dist[rows, j], points[rows, j]

    # A closest point strictly inside the triangle can be the orthogonal
    # projection of a box corner. Parallel face contacts are included too.
    a, b, c = tri.transpose(1, 0, 2)
    e1, e2 = b-a, c-a
    n = np.cross(e1, e2)
    norm = dot(n, n)
    n /= np.sqrt(np.where(norm > 0, norm, 1.))[:, None]
    delta = CORNERS*half-a[:, None]
    p = dot(delta, n[:, None])
    u = dot(np.cross(delta, e2[:, None]), n[:, None])
    v = dot(np.cross(e1[:, None], delta), n[:, None])
    valid = (norm[:, None] > 0) & (u >= 0.) & (v >= 0.) & (u+v <= np.sqrt(norm)[:, None])
    dist = np.where(valid, abs(p), np.inf)
    j = dist.argmin(1)
    improve = dist[rows, j] < best
    best[improve] = dist[rows, j][improve]
    witness[improve] = (CORNERS[j]*half-p[rows, j, None]*n)[improve]
    return best, witness


def measure_local(tri, half, group):
    """Rows for all indexed faces, reduced only after per-group pruning."""
    value = signed(tri, half)
    rows = np.arange(len(tri))
    col = value.argmin(1)
    best, witness = value[rows, col], tri[rows, col]
    upper = np.full(group.max()+1, np.inf)
    np.minimum.at(upper, group, best)
    lower = np.linalg.norm(np.maximum(0., np.maximum(tri.min(1), -tri.max(1))-half), axis=1)
    overlap = lower == 0.
    if overlap.any():
        depth, p = inside(tri[overlap], half)
        active = rows[overlap][depth <= 0.]
        best[active], witness[active] = depth[depth <= 0.], p[depth <= 0.]
    # The box bounds prove these omitted triangles cannot improve their group.
    candidates = (best > 0.) & (lower < upper[group])
    if candidates.any():
        best[candidates], witness[candidates] = outside(tri[candidates], half)
    return best, witness, value.max(1)


def nearest_box(p, half):
    if (abs(p)>half).any():
        return np.clip(p, -half, half)
    i = (half-abs(p)).argmin()
    result = p.copy()
    result[i] = half[i] if p[i] >= 0 else -half[i]
    return result


def raw_intersections(actor, box):
    """Return proper non-coplanar intersections in unfitted world-space data."""
    low, high = actor.min(1), actor.max(1)
    ais, bis = [], []
    for j, tri in enumerate(box):
        hit = np.flatnonzero(((high >= tri.min(0)) & (low <= tri.max(0))).all(1))
        ais.extend(hit.tolist())
        bis.extend([j]*len(hit))
    if not ais:
        return []
    a, b = actor[ais], box[bis]

    def traces(source, target):
        # Segment/triangle intersection in both directions. Parallel or
        # coplanar edges do not by themselves establish a proper crossing.
        p, q, r = target[:, 0:1], target[:, 1:2], target[:, 2:3]
        e, f = q-p, r-p
        d = np.roll(source, -1, axis=1)-source
        h = np.cross(d, f)
        det = dot(e, h)
        good = abs(det)>1.e-16
        den = np.where(good, det, 1.)
        s = source-p
        k = np.cross(s, e)
        u, v, t = dot(s, h)/den, dot(d, k)/den, dot(f, k)/den
        good &= (u >= 0) & (v >= 0) & (u+v <= 1) & (t >= 0) & (t <= 1)
        return np.where(good[..., None], source+t[..., None]*d, np.nan)

    points = np.concatenate([traces(a, b), traces(b, a)], axis=1)
    chords = []
    for index in np.flatnonzero(np.isfinite(points[:, :, 0]).sum(1)>=2):
        hits = points[index]
        hits = hits[np.isfinite(hits[:, 0])]
        squared = np.sum((hits[:, None]-hits[None])**2, axis=-1)
        i, j = np.unravel_index(squared.argmax(), squared.shape)
        if squared[i, j] > 1.e-20:
            chords.append((ais[index], bis[index], hits[i], hits[j]))
    return chords


def inset_depth(triangle, box):
    """Independent bisection using the raw triangle planes, for negative peaks."""
    a, b, c = box.transpose(1, 0, 2)
    n = unit(np.cross(b-a, c-a))
    n[dot(n, a-box.mean((0, 1)))<0] *= -1
    offsets = dot(n, a)

    def contains(depth):
        polygon = list(triangle)
        for normal, offset in zip(n, offsets-depth):
            clipped = []
            start = polygon[-1]
            ds = start @ normal-offset
            for end in polygon:
                de = end @ normal-offset
                if (ds <= 0) != (de <= 0):
                    clipped.append(start+(end-start)*(ds/(ds-de)))
                if de <= 0:
                    clipped.append(end)
                start, ds = end, de
            if not clipped:
                return False
            polygon = clipped
        return True

    lo, hi = 0., np.linalg.norm(box.max((0, 1))-box.min((0, 1)))
    for _ in range(36):
        middle = (lo+hi)/2
        if contains(middle):
            lo = middle
        else:
            hi = middle
    return lo
