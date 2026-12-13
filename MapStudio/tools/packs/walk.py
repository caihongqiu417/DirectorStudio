"""Measure straight tracks described by *-path.json against matching .zaojing media.

Run python -B tools/packs/walk.py <review folder>. This is a straight-path
clearance test in metres, independent of host navigation and physics.
"""
from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import ZipFile

import numpy as np

from audit import barycentric, read_glb, require


STEP = .08
WIDTH, HEIGHT, RISE = .5, 1.8, .21
EPS = 1e-5  # numerical tolerance in metres, not extra stair clearance
SOLE = .01  # unevenness allowed across the tread (inlays and screw heads)
LANES = [-.2, -.1, 0, .1, .2]


def load(path, start, end):
    """Only the exported rigid prop subset is supported. Reject silent omissions."""
    triangles, owners, cache = [], [], {}
    with ZipFile(path) as project:
        world = json.loads(project.read("world.json"))
        require(world["format"] == "zaojing/world@1", "unexpected project version")
        land = world["terrain"]
        require(land["relief"] == 0 and land["water"] is None and
                land["span"]/2 >= np.abs([start,end]).max()+WIDTH/2, "expected dry, flat ground at 0 m")
        assets = {a["id"]: a for a in world["assets"]}
        for node in world["nodes"]:
            body, key = node["body"], node["id"]
            if not node["visible"] or body["kind"] == "light":
                continue
            require(body["kind"] == "prop" and node["snap"] == "absolute" and
                    not node.get("rest") and not node.get("anchor"), f"{key}: expected absolute prop")
            rx, yaw, rz = node["rotation"]
            require(rx == rz == 0 and node["scale"] == [1, 1, 1], f"{key}: expected yaw-only rotation")
            asset = assets[body["asset"]]
            digest = asset["hash"]
            if digest not in cache:
                raw = project.read("media/"+digest)
                require(sha256(raw).hexdigest() == digest, f"{key}: media hash mismatch")
                local = read_glb(raw)[0]
                low, high = local.min((0, 1)), local.max((0, 1))
                origin = (low+high)/2
                origin[1] = low[1]
                cache[digest] = (local-origin, high[1]-low[1])
            local, native = cache[digest]
            height = body.get("height", asset["height"])
            require(abs(height-native) <= .001, f"{key}: expected authored dimensions")
            # Match the context-independent pivot and height used by Models.instances.
            c, s = np.cos(np.radians(yaw)), np.sin(np.radians(yaw))
            rotation = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
            world_tri = (local * (height/native)) @ rotation.T + node["position"]
            triangles.append(world_tri)
            owners.extend([key]*len(local))
    require(triangles, "empty project")
    # In the measurement frame the start is the origin and forward is -Z.
    delta = end-start
    length = np.linalg.norm(delta)
    require(length > 0, "route endpoints must differ")
    dx, dz = delta/length
    t = np.concatenate(triangles)
    t[..., [0,2]] = (t[..., [0,2]]-start) @ np.array([[-dz,-dx],[dx,-dz]])
    return t, np.asarray(owners), length


def clip(points, axis, limit, sign):
    """Clip in 3D so a vertical face or zero-width projection remains a hit."""
    if not points:
        return []
    out, a = [], points[-1]
    for b in points:
        left, right = sign*(a[axis]-limit), sign*(b[axis]-limit)
        if (left < 0) != (right < 0):
            out.append(a + (b-a)*(left/(left-right)))
        if right >= 0:
            out.append(b)
        a = b
    return out


def slice_heights(triangles, owners, lo, hi):
    # Clip every candidate triangle to the continuous swept XZ strip, not
    # just its vertices or a series of ray positions. Each clipped polygon
    # has a connected Y interval, including for narrow crosswise barriers.
    for tri, owner in zip(triangles, owners):
        points = clip(list(tri), 0, -WIDTH/2, 1)
        points = clip(points, 0, WIDTH/2, -1)
        points = clip(points, 2, lo, 1)
        points = clip(points, 2, hi, -1)
        if points:
            ys = [p[1] for p in points]
            yield min(ys), max(ys), str(owner)


def support(triangles, owners, z, previous):
    # Only upper faces within 18 degrees of level carry a foot. Three nearby
    # rays along Z keep a narrow plank seam from being mistaken for a pit.
    normals = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
    valid = normals[:, 1] > np.linalg.norm(normals, axis=1)*.95
    t, n, ids = triangles[valid], normals[valid], owners[valid]
    lanes = []
    for x in LANES:
        best = (0., None)
        for probe in (z, z-.03, z+.03):
            hit = barycentric(t[:, :, [0, 2]], [x, probe])
            a, m = t[hit, 0], n[hit]
            ys = a[:, 1]+((a[:, 0]-x)*m[:, 0]+(a[:, 2]-probe)*m[:, 2])/m[:, 1]
            for y, key in zip(ys, ids[hit]):
                if best[0] < y <= previous+RISE+EPS:
                    best = (float(y), str(key))
        lanes.append(best)
    return lanes


def measure(t, owners, length):
    low, high = t.min(1), t.max(1)
    inside = (low[:, 0] <= WIDTH/2) & (high[:, 0] >= -WIDTH/2)
    t, owners, low, high = t[inside], owners[inside], low[inside, 2], high[inside, 2]
    samples, blocked, nearest = [], set(), None
    prior_z, prior_y, prior_ids = 0., 0., []
    for z in [*np.arange(0, -length, -STEP), -length]:
        z = round(float(z), 6)
        near = (low <= z+.03) & (high >= z-.03)
        feet = support(t[near], owners[near], z, prior_y)
        y = max(h for h, _ in feet)
        supported = [i for i, (h, _) in enumerate(feet) if y-h <= SOLE+EPS]
        support_ids = sorted({feet[i][1] for i in supported if feet[i][1] is not None})
        errors, obstacles = [], set()
        if not (min(supported) < len(LANES)//2 < max(supported)):
            errors.append("insufficient support across both feet")
            obstacles.update(support_ids)
        if abs(y-prior_y) > RISE+EPS:
            errors.append("step exceeds limit")
            obstacles.update(prior_ids+support_ids)
        # Test the entire horizontal step at the higher landing. Ignore only
        # small floor details, bounded by the same maximum climb as the feet.
        base, ceiling = max(prior_y, y), None
        over = (low <= prior_z) & (high >= z)
        for bottom, top, key in slice_heights(t[over], owners[over], z, prior_z):
            if top <= min(base+SOLE, min(prior_y, y)+RISE)+EPS:
                continue
            gap = max(0., float(bottom-base))
            if gap < HEIGHT-EPS:
                obstacles.add(key)
            if ceiling is None or gap < ceiling["clearanceM"]:
                ceiling = {"clearanceM": gap, "node": key}
        if ceiling is not None:
            ceiling["clearanceM"] = round(ceiling["clearanceM"], 6)
            if ceiling["clearanceM"] < HEIGHT-EPS:
                errors.append("swept body obstructed")
            if nearest is None or ceiling["clearanceM"] < nearest["clearanceM"]:
                nearest = {**ceiling, "distanceRangeM": [-prior_z, -z]}
        blocked.update(obstacles)
        samples.append(dict(distanceM=-z, footM=round(y, 6), deltaM=round(y-prior_y, 6),
                            lanesM=[round(h, 6) for h, _ in feet], support=support_ids,
                            overhead=ceiling, blockers=sorted(obstacles), failures=errors))
        prior_z, prior_y, prior_ids = z, y, support_ids
    return dict(ok=not any(row["failures"] for row in samples), samples=samples, tightest=nearest,
                maxStepM=max(abs(row["deltaM"]) for row in samples), blockers=sorted(blocked))


def main(folder):
    require(not folder.is_relative_to(Path(__file__).resolve().parents[3]), "use an external output folder")
    report = dict(spacingM=STEP, widthM=WIDTH, heightM=HEIGHT,
                  stepLimitM=RISE, treadToleranceM=SOLE, laneOffsetsM=LANES, routes={})
    for trace in sorted(folder.glob("*-path.json")):
        filename = trace.name.removesuffix("-path.json")+".zaojing"
        try:
            samples = np.asarray(json.loads(trace.read_bytes())["samples"])
            start, end = samples[[0,-1]][:,[0,2]]
            result = measure(*load(folder/filename, start, end))
            result.update(startXZ=start.tolist(), endXZ=end.tolist())
        except Exception as exc:
            result = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        report["routes"][filename] = result
        print(filename, json.dumps({k: v for k, v in result.items() if k != "samples"}))
    report["ok"] = bool(report["routes"]) and all(row["ok"] for row in report["routes"].values())
    (folder/"walk.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]).resolve()))
