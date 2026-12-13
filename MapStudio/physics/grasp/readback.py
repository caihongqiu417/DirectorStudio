"""Read the archived Player evidence, never open the original project for writing."""
import json
import os
from pathlib import Path
import struct

import numpy as np
from scipy.spatial.transform import Rotation as R

ROOT = Path(__file__).resolve().parents[3]
OUT = Path(os.environ["MAP_DIST"]).resolve()
SOURCE = ROOT / "Evidence/PropRecastVerified"


def load(path):
    return json.loads(path.read_text("utf-8-sig"))


def write(name, data):
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, allow_nan=False), encoding="utf8")


def vec(d):
    return np.array([d[k] for k in "xyz"])


def quat(d):
    return R.from_quat([d[k] for k in "xyzw"])


def reflect(v):
    return (v * [-1, 1, 1]).tolist()


def rotation(q):
    return (q.as_quat() * [1, -1, -1, 1]).tolist()


def integer(f):
    return struct.unpack("<i", f.read(4))[0]


def topology(f):
    # .NET BinaryWriter format from PartnerHandsProbe.Topology.
    parts = []
    for _ in range(integer(f)):
        length = shift = 0
        while True:
            b = f.read(1)[0]
            length |= (b & 127) << shift
            if b < 128:
                break
            shift += 7
        name = f.read(length).decode()
        n, count = integer(f), integer(f)
        labels = np.fromfile(f, "u1", n)
        faces = np.fromfile(f, "<i4", count).reshape(-1, 3)
        parts.append((name, labels, faces))
    return parts


def poses(f, parts):
    return [np.fromfile(f, "<f4", 3*len(labels)).reshape(-1, 3).astype(float)
            for _, labels, _ in parts]


def closest(p, triangles):
    # Interior projection in barycentric coordinates, plus all three edge cases.
    a, b, c = np.moveaxis(triangles, 1, 0)
    def dot(u, v):
        return np.einsum("ij,ij->i", u, v)
    ab, ac, ap = b-a, c-a, p-a
    n = np.cross(ab, ac)
    det = dot(n, n)
    v = dot(np.cross(ap, ac), n) / np.maximum(det, 1e-25)
    w = dot(np.cross(ab, ap), n) / np.maximum(det, 1e-25)
    ok = (v >= 0) & (w >= 0) & (v+w <= 1) & (det > 1e-25)
    points = [a[ok] + v[ok,None]*ab[ok] + w[ok,None]*ac[ok]]
    for base, edge in [(a, ab), (b, c-b), (c, a-c)]:
        f = np.clip(dot(p-base, edge) / np.maximum(dot(edge, edge), 1e-20), 0, 1)
        points.append(base + edge*f[:,None])
    points = np.vstack(points)
    return points[np.argmin(dot(points-p, points-p))]


def sample(parts, vertices, reference, sockets):
    labels = np.concatenate([p[1] for p in parts])
    v = np.vstack(vertices)
    palm = v[labels == 0]
    center = palm.mean(0)
    if reference is None:
        reference = palm-center
    # Rotation proxy of the palm skin patch, relative to frame zero.
    u, _, vt = np.linalg.svd((palm-center).T @ reference)
    q = R.from_matrix(u @ np.diag([1, 1, np.sign(np.linalg.det(u@vt))]) @ vt)
    faces = [(name, xyz[tri[(roles[tri] == 0).all(axis=1)]])
             for (name, roles, tri), xyz in zip(parts, vertices)]
    pads, metrics = {}, {}
    for key, target in sockets.items():
        choices = [(name, closest(target, mesh)) for name, mesh in faces if len(mesh)]
        material, near = min(choices, key=lambda a: np.linalg.norm(a[1]-target))
        pads[key] = reflect(near)
        # Nearest finger vertex per material, separated from the palm-only faces.
        finger = {}
        for (name, roles, _), xyz in zip(parts, vertices):
            if (roles > 0).any():
                distance = np.linalg.norm(xyz[roles > 0]-target, axis=1)
                ix = np.argmin(distance)
                finger[name] = [round(1000*distance[ix], 3), int((roles[roles > 0][ix]+2)//3)]
        metrics[key] = dict(padMm=round(1000*np.linalg.norm(near-target), 3),
                            padMaterial=material, nearestFingerVertexMmAndDigit=finger)
    fingers = {}
    for d, name in enumerate(["thumb", "index", "middle", "ring", "little"]):
        chain = [v[labels == (3*d+i)] for i in [1, 2, 3]]
        if all(len(p) for p in chain):
            fingers[name] = [reflect(p.mean(0)) for p in chain]
    return dict(palm=reflect(center), rotation=rotation(q), pads=pads, fingers=fingers), metrics, reference


def export(folder, label):
    records = load(folder/"现场读数.json")["takes"]
    skin = load(folder/"四手与道具三角面.json")
    results = []
    for take in records:
        name = take["name"]
        scene = load(folder/(name+".director"))
        prop = next(p for p in scene["props"] if p["id"] == take["id"])
        grips = [dict(id=s["id"], position=reflect(vec(s["position"]))) for s in prop["sockets"]]
        rows = []
        with (folder/(name+"-四手.bin")).open("rb") as f:
            hands = [topology(f) for _ in skin[name]["order"]]
            reference = [None]*len(hands)
            assert integer(f) == len(take["samples"]) == len(skin[name]["frames"])
            for i, s in enumerate(take["samples"]):
                mesh = skin[name]["frames"][i]
                assert i == mesh["frame"] == s["frame"]
                x, q = vec(s["position"]), quat(s["orientation"])
                sockets = {g["id"]: x+q.apply(vec(g["position"])) for g in prop["sockets"]}
                actors, measures = {}, []
                for j, (who, parts) in enumerate(zip(skin[name]["order"], hands)):
                    actor, side = who.rsplit(" ", 1)
                    hand, metrics, reference[j] = sample(parts, poses(f, parts), reference[j], sockets)
                    actors.setdefault(actor, {})[{"R":"right", "L":"left"}[side]] = hand
                    measures.append(metrics)
                body = dict(id=take["id"], position=reflect(x), rotation=rotation(q), grips=grips)
                rows.append(dict(body=body, actors=[dict(id=k, hands=h, joints={}) for k,h in actors.items()],
                                 check=dict(owner=s["owner"], materials=measures,
                                            surfaces=mesh["handObject"], hands=mesh["performingHands"])))
            assert not f.read(1)
        results.append(dict(name=name, order=skin[name]["order"], fps=scene["fps"], rows=rows))
    write(label+".json", results)


def wrist():
    output, last = [], {}
    takes = load(OUT/"baseline.json")
    for s in load(SOURCE/"收手对照.json")["rows"]:
        q, forearm = quat(s["wristRotation"]), quat(s["elbowRotation"])
        relative = forearm.inv()*q
        mode = s["mode"]
        prev, local = last.get(mode, (q, relative))
        bend = None
        if mode == "原交接":
            # Match this telemetry by measured prop pose, never infer a wrist
            # from a different take. The proximal skin centroid is a proxy.
            rows = [t["rows"][s["frame"]] for t in takes]
            row, = [r for r in rows if np.linalg.norm(np.array(r["body"]["position"])-reflect(vec(s["prop"]))) < 1e-6]
            finger = row["actors"][1]["hands"]["left"]["fingers"]["middle"][0]
            a = np.array(reflect(vec(s["wrist"])-vec(s["elbow"])))
            b = np.array(finger)-reflect(vec(s["wrist"]))
            bend = np.degrees(np.arccos(np.clip(a@b/np.linalg.norm(a)/np.linalg.norm(b), -1, 1)))
        output.append(dict(frame=s["frame"], mode=mode, bendProxyDegrees=bend,
                           worldDegrees=np.degrees((q*prev.inv()).magnitude()),
                           relativeDegrees=np.degrees((relative*local.inv()).magnitude())))
        last[mode] = q, relative
    write("wrist.json", output)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    export(SOURCE, "baseline")
    wrist()
    export(ROOT/"Evidence/PropRecastFinal", "candidate")
