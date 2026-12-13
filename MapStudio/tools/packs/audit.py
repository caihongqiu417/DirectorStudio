"""Offline acceptance checks for the static, baked parts produced by this pack.

Run with python -B tools/packs/audit.py <external build folder>.
This deliberately accepts a narrower profile than general glTF 2.0.
"""
from collections import Counter
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image


MAX_BYTES, MAX_TRIS, MAX_SIDE = 5 * 1024**2, 12000, 512
EPS = 0.001  # metre tolerance for nominal dimensions and the ground pivot


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_glb(raw):
    magic, version, length, js, kind = struct.unpack_from("<4sIII4s", raw)
    require((magic, version, length, kind) == (b"glTF", 2, len(raw), b"JSON") and js % 4 == 0,
            "invalid GLB header or JSON chunk")
    doc = json.loads(raw[20:20+js])
    n, kind = struct.unpack_from("<I4s", raw, 20+js)
    data = memoryview(raw)[28+js:]
    require(kind == b"BIN\0" and n == len(data) and n % 4 == 0, "invalid BIN chunk")
    buf, = doc["buffers"]
    require("uri" not in buf and 0 <= n-buf["byteLength"] <= 3, "expected a single embedded buffer")
    require(doc["asset"]["version"] == "2.0" and not any(doc.get(k) for k in
            ("skins", "animations", "extensionsRequired")), "expected baked static glTF 2.0")
    node, = doc["nodes"]
    require(doc["scenes"][doc.get("scene", 0)]["nodes"] == [0] and node["mesh"] == 0 and
            not any(k in node for k in ("matrix", "scale", "rotation", "translation", "children")),
            "expected one root with transforms baked into vertices")
    mesh, = doc["meshes"]

    def view(index):
        v = doc["bufferViews"][index]
        start, size = v.get("byteOffset", 0), v["byteLength"]
        require(index >= 0 and v["buffer"] == 0 and start >= 0 and size > 0 and
                start+size <= buf["byteLength"] and "byteStride" not in v, "invalid packed bufferView")
        return data[start:start+size]

    def attr(index, width):
        a = doc["accessors"][index]
        start = a.get("byteOffset", 0)
        require(index >= 0 and start >= 0 and start % 4 == 0 and "sparse" not in a and
                a["componentType"] == 5126 and a["type"] == f"VEC{width}" and a["count"] > 0,
                "expected packed float attributes")
        arr = np.frombuffer(view(a["bufferView"]), "<f4", a["count"]*width, start)
        require(np.isfinite(arr).all(), "non-finite vertex data")
        return arr.astype(float).reshape((-1, 3, width))

    images = []
    for info in doc["images"]:
        require("uri" not in info and info["mimeType"] == "image/jpeg", "expected embedded JPEG")
        with Image.open(BytesIO(view(info["bufferView"]))) as im:
            require(im.format == "JPEG" and max(im.size) <= MAX_SIDE and im.mode == "RGB",
                    "texture format, dimensions or channels")
            im.load()
            images.append(im.size)

    def texture(slot):
        i = slot["index"]
        source = doc["textures"][i]["source"]
        require(i >= 0 and 0 <= source < len(images) and slot.get("texCoord", 0) == 0,
                "invalid texture reference")
        return source

    tris, normals, mapped = [], [], 0
    for primitive in mesh["primitives"]:
        require(primitive.get("mode", 4) == 4 and "indices" not in primitive and "targets" not in primitive,
                "expected non-indexed static triangles")
        attrs = primitive["attributes"]
        pos, norm, uv = (attr(attrs[k], d) for k, d in
                         (("POSITION", 3), ("NORMAL", 3), ("TEXCOORD_0", 2)))
        require(len(pos) == len(norm) == len(uv), "attribute length mismatch")
        bounds = doc["accessors"][attrs["POSITION"]]
        require(np.allclose(bounds["min"], pos.min((0, 1)), atol=1e-6) and
                np.allclose(bounds["max"], pos.max((0, 1)), atol=1e-6), "stale accessor bounds")
        require(primitive["material"] >= 0, "invalid material reference")
        material = doc["materials"][primitive["material"]]
        pbr = material["pbrMetallicRoughness"]
        rgba = pbr.get("baseColorFactor", [1]*4)
        require(len(rgba) == 4 and all(0 <= v <= 1 for v in
                [*rgba, pbr.get("roughnessFactor", 1), pbr.get("metallicFactor", 1)]), "invalid PBR factors")
        if "baseColorTexture" in pbr:
            base = texture(pbr["baseColorTexture"])
            normal = texture(material["normalTexture"])
            orm = texture(pbr["metallicRoughnessTexture"])
            require(len({base, normal, orm}) == 3 and texture(material["occlusionTexture"]) == orm,
                    "expected separate base, normal and packed ORM")
            u, v = uv[:, 1]-uv[:, 0], uv[:, 2]-uv[:, 0]
            require(np.all(np.abs(u[:, 0]*v[:, 1]-u[:, 1]*v[:, 0]) > 1e-14),
                    "collapsed texture triangle")
            mapped += 1
        tris.append(pos)
        normals.append(norm)
    require(mapped, "part has no textured PBR material")
    return np.concatenate(tris), np.concatenate(normals), {
        "imagesPx": images, "primitives": len(tris), "texturedPrimitives": mapped,
    }


def inside_portal(t, width, height):
    # Separating axes in XY. A triangle projected to even a line across the
    # opening obstructs a path along Z. Leave 1 cm on each side for trims.
    q = t[:, :, :2] - [0, height/2]
    half = np.array([width, height])/2 - .01
    require(np.all(half > 0), "invalid portal clearance")
    in_box = ((q.min(1) < half) & (q.max(1) > -half)).all(1)
    edges = np.roll(q, 1, axis=1) - q
    axes = edges[:, :, ::-1] * [-1, 1]
    dots = q @ axes.transpose(0, 2, 1)
    radius = np.abs(axes) @ half
    separated = ((dots.min(1) > radius) | (dots.max(1) < -radius)).any(1)
    return int((in_box & ~separated).sum())


def barycentric(faces, point):
    """Return projected triangle membership, skipping edge-on faces."""
    a, b, c = (faces[..., i, :] for i in range(3))
    u, v, w = b-a, c-a, point-a

    def det(r, s):
        return r[..., 0]*s[..., 1] - r[..., 1]*s[..., 0]

    denom = det(u, v)
    sign = np.sign(denom)
    x, y = det(w, v)*sign, det(u, w)*sign
    return ((np.abs(denom) > 1e-11) & (x >= -1e-8) & (y >= -1e-8) &
            (x+y <= np.abs(denom)+1e-8))


def probe_walk(t, normals, at):
    x, y, z = at
    mask = barycentric(t[:, :, [0, 2]], [x, z]) & (np.abs(normals[:, 1]) > 1e-6)
    a, n = t[mask, 0], normals[mask]
    heights = a[:, 1] + ((a[:, 0]-x)*n[:, 0] + (a[:, 2]-z)*n[:, 2])/n[:, 1]
    floor = heights[(n[:, 1] >= .95) & (heights <= y + .002)]
    above = heights[heights > y + .002]
    return dict(pointM=at, supportM=round(float(floor.max()), 6) if len(floor) else None,
                overheadM=round(float(above.min()-y), 6) if len(above) else None)


def seam(t, normals, axis, low, high, pitch):
    # Two copies at fixed pitch. Measure opposed end faces at the join in
    # projection. Their common area may be sparse for railings or boardwalks.
    cross = [i for i in range(3) if i != axis]
    cells = 96
    grid = (np.indices((cells, cells)).reshape(2, -1).T + .5) / cells
    grid = low[cross] + (high-low)[cross]*grid
    ends = []
    for sign, end in ((-1, low[axis]), (1, high[axis])):
        at_end = (np.abs(t[:, :, axis]-end).max(1) <= EPS) & (sign*normals[:, axis] > .99)
        occupied = np.zeros(len(grid), dtype=bool)
        for tri in t[at_end][:, :, cross]:
            occupied |= barycentric(tri, grid)
        ends.append(occupied)
    matched = int((ends[0] & ends[1]).sum())
    return dict(axis="xyz"[axis], pitchM=pitch, gapM=round(float(pitch-(high-low)[axis]), 7),
                grid=cells, sharedCells=matched, unmatchedCells=int((ends[0] ^ ends[1]).sum()))


def inspect(folder, item, result, pitch):
    path = (folder/item["file"]).resolve()
    require(path.is_relative_to(folder) and path.suffix.lower() == ".glb", "invalid asset path")
    require(path.stat().st_size <= MAX_BYTES, "file exceeds budget")
    raw = path.read_bytes()
    result.update(bytes=len(raw), sha256=sha256(raw).hexdigest())
    require(result["sha256"] == item["sha256"], "SHA-256 mismatch")
    t, norm, info = read_glb(raw)
    result.update(info, triangles=len(t))
    require(0 < len(t) <= MAX_TRIS, "triangle budget exceeded")
    lo, hi = t.min((0, 1)), t.max((0, 1))
    errors, warnings = result["errors"], result["warnings"]
    result.update(minM=lo.tolist(), maxM=hi.tolist(), sizeM=(hi-lo).tolist())
    if (np.any(hi-lo <= 0) or np.shape(item["size"]) != (3,) or
            not np.allclose(hi-lo, item["size"], atol=EPS, rtol=0)):
        errors.append("metre dimensions differ from manifest")
    if abs(lo[1]) > EPS or np.max(np.abs((hi+lo)[[0, 2]])) > 2*EPS:
        errors.append("expected ground pivot at XZ bounds centre")

    # Compare winding with shading normals and check that front and rear are
    # both present. Quantised edge balance permits duplicated closed solids.
    face = np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0])
    length = np.linalg.norm(face, axis=1)
    unit = face / np.maximum(length[:, None], 1e-15)
    volume = float((face*t[:, 0]).sum()/6)
    bad = int(((unit*norm.mean(1)).sum(1) < -1e-4).sum())
    front, back = (int((unit[:, 2]*s > .5).sum()) for s in (1, -1))
    degenerate = int((length < 1e-11).sum())
    vertices = np.rint(t*1e5).astype("<i8")
    # Sort whole triangles, independent of primitive/material order or winding.
    corners = vertices.view("V24").reshape((-1, 3))
    records = np.sort(corners, axis=1).view("V72").ravel()
    fingerprint = sha256(np.sort(records).tobytes()).hexdigest()
    points = vertices.view("V24").ravel().tolist()
    edges = Counter((points[i], points[i+1 if i % 3 != 2 else i-2]) for i in range(len(points)))
    unbalanced = sum(1 for (a, b), count in edges.items() if count > edges[b, a])
    result.update(geometrySha256=fingerprint, front=front, rear=back, reversed=bad,
                  degenerate=degenerate, unbalancedEdges=unbalanced, signedVolumeM3=volume)
    if not min(front, back) or bad or volume <= 0 or np.max(np.abs(np.linalg.norm(norm, axis=2)-1)) > .002:
        errors.append("winding, normals or front/rear invalid")
    if degenerate or unbalanced:
        warnings.append("check degenerate faces or open edges at 0.01 mm weld precision")
    if "portal" in item:
        hits = inside_portal(t, *item["portal"])
        result.update(portalM=item["portal"], blockingTriangles=hits)
        if hits:
            errors.append("portal obstructed")
    result["walk"] = [probe_walk(t, unit, p) for p in item.get("walk", [])]
    for hit in result["walk"]:
        if hit["supportM"] is None or abs(hit["supportM"]-hit["pointM"][1]) > .002:
            errors.append(f"no upward support within 2 mm at {hit['pointM']}")
    require(item.get("seam", "") in ("", "x", "xz"), "unknown seam axes")
    result["seams"] = [seam(t, unit, "xyz".index(k), lo, hi, pitch) for k in item.get("seam", "")]
    for join in result["seams"]:
        if abs(join["gapM"]) > EPS:
            errors.append("repeat pitch does not match bounds")
        if not join["sharedCells"]:
            warnings.append("no overlapping flat end faces sampled on "+join["axis"])


def main(folder):
    require(not folder.is_relative_to(Path(__file__).resolve().parents[3]), "use an external output folder")
    report = {"items": [], "packs": {}, "errors": [],
              "limits": {"triangles": MAX_TRIS, "textureSidePx": MAX_SIDE, "bytes": MAX_BYTES}}
    seen, keys = {}, set()
    try:
        doc = json.loads((folder/"manifest.json").read_bytes())
        require(doc["format"] == "zaojing/parts@1" and doc["items"], "expected a nonempty parts manifest")
        require(doc["axes"] == "RH +Y up +Z front" and doc["units"] == "m", "wrong axes or units")
        for item in doc["items"]:
            key, pack = item["key"], item["pack"]
            row = dict(key=key, pack=pack, name=item["name"], errors=[], warnings=[])
            report["items"].append(row)
            try:
                require(key not in keys, "duplicate part key")
                keys.add(key)
                require(item["license"] in ("项目原创几何 · 贴图 CC0-1.0", "CC0-1.0") and item["author"] and
                        item["source"] and item["redistribution"], "incomplete provenance")
                require(item["textures"] and all(doc["materials"][k]["license"] == "CC0-1.0" and
                        doc["materials"][k]["authors"] for k in item["textures"]), "texture licence missing")
                inspect(folder, item, row, doc["profiles"][pack]["pitchM"])
                require(item["triangles"] == row["triangles"] and item["bytes"] == row["bytes"],
                        "stale budget metadata")
                shape = row["geometrySha256"]
                require(shape not in seen, f"geometry already used by {seen.get(shape)}")
                seen[shape] = key
            except Exception as exc:
                row["errors"].append(f"{type(exc).__name__}: {exc}")
            stats = report["packs"].setdefault(pack, Counter())
            stats.update(parts=1, bytes=row.get("bytes", 0), triangles=row.get("triangles", 0),
                         images=len(row.get("imagesPx", [])), seams=len(row.get("seams", [])),
                         walk=len(row.get("walk", [])), portals=int("portal" in item),
                         failed=int(bool(row["errors"])), warnings=len(row["warnings"]))
            if row["errors"] or row["warnings"]:
                print(key, row["errors"], row["warnings"])
    except Exception as exc:
        report["errors"].append(f"{type(exc).__name__}: {exc}")
    report["ok"] = not report["errors"] and all(not r["errors"] for r in report["items"])
    (folder/"audit.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "items"}))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]).resolve()))
