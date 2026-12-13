"""Rebuild the two fitted costume assets in a separate output directory.

This is a conversion recipe for the exact donor files listed in app/hero/CREDITS.md.
The measurements refer to their bind poses in metres, Y up, facing +Z.
"""

import hashlib
import io
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.spatial.transform import Rotation


class Model:
    def __init__(self, file):
        with file.open("rb") as f:
            magic, v, n, jlen, kind = struct.unpack("<4sIII4s", f.read(20))
            if (
                magic != b"glTF"
                or v != 2
                or kind != b"JSON"
                or n != file.stat().st_size
            ):
                raise ValueError(f"Unexpected GLB header in {file}")
            self.h = h = json.loads(f.read(jlen))
            f.read(8)
            self.buf = f.read()
        self.bones = [h["nodes"][i]["name"] for i in h["skins"][0]["joints"]]
        self.world = {}

        def visit(i, m):
            node = h["nodes"][i]
            t = np.eye(4)
            t[:3, :3] = Rotation.from_quat(
                node.get("rotation", [0, 0, 0, 1])
            ).as_matrix() @ np.diag(node.get("scale", [1] * 3))
            t[:3, 3] = node.get("translation", [0] * 3)
            m = m @ t
            self.world[node.get("name", "")] = m
            for j in node.get("children", []):
                visit(j, m)

        for n in h["scenes"][0]["nodes"]:
            visit(n, np.eye(4))

    def acc(self, i):
        a = self.h["accessors"][i]
        b = self.h["bufferViews"][a["bufferView"]]
        dtype = {5121: "u1", 5123: "u2", 5125: "u4", 5126: "f4"}[a["componentType"]]
        n = {"SCALAR": 1, "VEC3": 3, "VEC2": 2, "VEC4": 4, "MAT4": 16}[a["type"]]
        w = np.dtype(dtype).itemsize
        return np.ndarray(
            (a["count"], n),
            dtype=dtype,
            buffer=self.buf,
            offset=b.get("byteOffset", 0) + a.get("byteOffset", 0),
            strides=(b.get("byteStride", w * n), w),
        )

    def mesh(self, name=0):
        p = (
            self.h["meshes"][name]
            if isinstance(name, int)
            else next(m for m in self.h["meshes"] if m["name"].startswith(name))
        )["primitives"][0]
        return {
            **{k: self.acc(a) for k, a in p["attributes"].items()},
            "tri": self.acc(p["indices"]).reshape((-1, 3)),
        }


def smooth(start, end, x):
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def segment(p, s, t, ds, dt):
    axis = t - s
    a, b = axis / np.linalg.norm(axis), (dt - ds) / np.linalg.norm(dt - ds)
    c = np.cross(a, b)
    R = Rotation.from_rotvec(c / np.linalg.norm(c) * np.arccos(a @ b)).as_matrix()
    f = (p - s) @ axis / (axis @ axis)
    return f, ds + (p - s - f[:, None] * axis) @ R.T + f[:, None] * (dt - ds), R


def remap(data, source, target, scholar):
    p = data["POSITION"].astype("f8")
    normal = data["NORMAL"].astype("f8")
    links = data["JOINTS_0"]
    weights = data["WEIGHTS_0"].copy()
    x, y, z = p.T
    ax = np.abs(x)
    # Preserve boot depth and map the knee, waist, shoulders and eyes to the target skeleton.
    line = (
        [0, 0.1, 0.50, 0.87, 1.257, 1.355, 1.45, 1.68]
        if scholar
        else [0, 0.10, 0.45, 0.805, 1.335, 1.398, 1.525, 1.75]
    )
    dest = (
        [0.002, 0.084, 0.422, 0.767, 1.184, 1.288, 1.393, 1.598]
        if scholar
        else [-0.024, 0.076, 0.470, 0.857, 1.295, 1.410, 1.528, 1.765]
    )
    offsets = (
        [0.019, 0.019, -0.038, -0.016, 0.008, 0.003, -0.009, -0.009]
        if scholar
        else [0.024, 0.024, -0.014, -0.035, -0.032, -0.007, 0.001, 0.001]
    )
    out = np.stack(
        [
            x * (0.90 if scholar else 0.89),
            np.interp(y, line, dest),
            z + np.interp(y, line, offsets),
        ],
        axis=1,
    )
    trans = {
        "Hips": "root",
        "Spine02": "spine04",
        "Spine01": "spine03",
        "Spine": "spine01",
        "neck": "neck01",
        "Head": "head",
        "head_end": "head",
        "headfront": "head",
    }
    is_hand = np.zeros(len(x), dtype=bool)
    for sign, side, suffix in [(1, "Left", ".L"), (-1, "Right", ".R")]:
        for frm, to in zip(
            ["UpLeg", "Leg", "Foot", "ToeBase", "Shoulder", "Arm", "ForeArm", "Hand"],
            [
                "upperleg01",
                "lowerleg01",
                "foot",
                "foot",
                "clavicle",
                "upperarm01",
                "lowerarm01",
                "wrist",
            ],
        ):
            trans[side + frm] = to + suffix
        names = ["Arm", "ForeArm", "Hand"]
        s, e, w = [source.world[side + k][:3, 3] for k in names]
        ds, de, dw = [target.world[trans[side + k]][:3, 3] for k in names]
        a, U, A = segment(p, s, e, ds, de)
        b, L, B = segment(p, e, w, de, dw)
        arm = (sign * x > 0.10) & (y > 0.65) & (y < 1.445)
        near = (sign * x > 0.289) & (y > 0.685) & (z > -0.09) & (z < 0.19)
        near |= np.sqrt(((p - w) ** 2).sum(axis=1)) < 0.175
        arm &= (z > -0.11) & (z < 0.19) & (y > 0.87)
        arm |= (sign * x > 0.32) & (y > 0.67) & (z > -0.09) & (z < 0.19)
        arm_weight = np.sum(
            weights
            * np.isin(
                links,
                [
                    i
                    for i, k in enumerate(source.bones)
                    if k.startswith(side)
                    and k[len(side) :].startswith(("Arm", "ForeArm", "Hand"))
                ],
            ),
            axis=1,
        )
        blend = (np.maximum(arm_weight, near * smooth(0.2, 0.8, b)) * arm)[:, None]
        mix = smooth(0.63, 1.18, a)[:, None]
        out += blend * (U + (L - U) * mix - out)
        normal += blend * ((1 - mix) * (normal @ A.T) + mix * (normal @ B.T) - normal)
        is_hand |= arm & near & (b > (0.978 if scholar else 1.008))
    # Remove baked facial features and fingers. Keep headgear and hair.
    tri = data["tri"]
    tx, ty, tz = [c[tri].mean(axis=1) for c in [ax, y, z]]
    if scholar:
        b = source.h["bufferViews"][source.h["images"][1]["bufferView"]]
        image = np.asarray(
            Image.open(
                io.BytesIO(
                    source.buf[b["byteOffset"] : b["byteOffset"] + b["byteLength"]]
                )
            )
        )
        u, v = (
            np.clip(
                data["TEXCOORD_0"] * [image.shape[1], image.shape[0]],
                0,
                np.array([image.shape[1], image.shape[0]]) - 1,
            )
            .astype(int)
            .T
        )
        dark = image[v, u, 0][tri].mean(axis=1) < 89
        lock = dark & (tx > 0.046 - 0.85 * np.maximum(0, ty - 1.485)) & (tz > 0.08)
        mask = (
            (ty > 1.356)
            & (ty < 1.524)
            & (tz > 0.015)
            & ~lock
            & ~(dark & (tx > 0.054) & (ty > 1.393))
        )
        # Preserve the scalp and tuck the duplicate ear under the live head mesh.
        side = (ax > 0.046) & (z < 0.087) & (z > -0.032) & (y > 1.395) & (y < 1.565)
        out[side, 0] *= 1.08
        fold = (
            smooth(1.3, 1.334, y)
            * smooth(1.376, 1.355, y)
            * smooth(0.06, 0.035, ax)
            * smooth(0.054, 0.064, z)
        )
        out[:, 2] -= 0.027 * fold
        hair = smooth(1.377, 1.435, y)
        out[:, 0] += 0.004 * hair
        out[:, 2] += 0.004 * hair
        # Clear the eyes and soften the temple edge.
        out[:, 0] += (
            np.sign(x) * 0.007 * hair * smooth(0.123, 0.14, z) * smooth(1.527, 1.481, y)
        )
        # Tailor the diagonal back trim flush to the coat.
        band = (x < -0.086) & (z < -0.011) & (y > 1.243) & (y < 1.47)
        mask |= (
            (x[tri].mean(axis=1) < -0.084) & (tz < -0.012) & (ty > 1.259) & (ty < 1.477)
        )
        out[band, 1] -= 0.038 * smooth(1.24, 1.27, y[band])
        out[:, 1] -= (
            0.038
            * smooth(1.282, 1.337, y)
            * smooth(1.388, 1.36, y)
            * smooth(-0.078, -0.032, z)
            * smooth(0.109, 0.073, ax)
        )
    else:
        mask = (
            (ty > 1.398)
            & (ty < 1.552)
            & (tz > 0.025)
            & (tx < 0.086)
            & ((tz < 0.151) | (ty < 1.53))
        )
        fold = (
            smooth(1.33, 1.37, y)
            * smooth(1.411, 1.397, y)
            * smooth(0.058, 0.026, ax)
            * smooth(0.062, 0.073, z)
        )
        out[:, 2] -= 0.017 * fold
        out[:, 0] += x * 0.08 * smooth(1.405, 1.517, y)
        out[:, 1] -= (
            0.035
            * smooth(1.344, 1.399, y)
            * smooth(1.417, 1.40, y)
            * smooth(-0.052, -0.035, z)
            * smooth(0.102, 0.08, ax)
        )
        # Flatten isolated excess volume into the waist belt.
        out[:, 2] = np.where(
            (y > 0.97) & (y < 1.15) & (z > 0.19),
            np.minimum(out[:, 2], 0.153),
            out[:, 2],
        )
        mask |= (x[tri].mean(axis=1) > 0.252) & (ty < 0.9) & (tz < -0.064)
        out[:, 2] = np.where(
            (y > 0.56) & (y < 1.0) & (x > 0.22),
            np.maximum(out[:, 2], -0.123),
            out[:, 2],
        )
    mask |= is_hand[tri].sum(axis=1) > 1
    # Remove detached fragments of the donor face and wrists.
    _, ri = np.unique(p, axis=0, return_inverse=True)
    t = ri[tri[~mask]]
    mat = coo_matrix(
        (np.ones(t.size, dtype="i1"), (t.ravel(), t[:, [1, 2, 0]].ravel())),
        shape=(ri.max() + 1, ri.max() + 1),
    )
    _, label = connected_components(mat, directed=False)
    mask |= np.bincount(label)[label[ri[tri[:, 0]]]] < 65
    indices = np.array(
        [
            target.bones.index(
                trans.get(k, "wrist.L" if k.startswith("LeftHand") else "wrist.R")
            )
            for k in source.bones
        ],
        dtype="u1",
    )[links]
    for sign, side in [(1, ".L"), (-1, ".R")]:
        foot = (x * sign > 0) & (y < 0.105)
        indices[foot] = target.bones.index("foot" + side)
        weights[foot] = [1, 0, 0, 0]
    # The source ponytail is a continuous surface. A height cut between head
    # and spine would stretch triangles across the neck on a glance.
    if scholar:
        tail = (y > 1.077) & (z < -0.081) & (ax < 0.125)
        w = smooth(1.08, 1.47, y[tail]) * 0.63 + 0.37
        indices[tail] = [
            target.bones.index("head"),
            target.bones.index("spine01"),
            0,
            0,
        ]
        weights[tail] = np.stack([w, 1 - w, 0 * w, 0 * w], axis=1)

        out[tail, 0] = x[tail] * 0.90
        out[tail, 1] = np.interp(y[tail], line, dest)
        out[tail, 2] = (
            z[tail]
            + np.interp(y[tail], line, offsets)
            - 0.024 * smooth(1.49, 1.23, y[tail])
        )
    else:
        belt = (z < -0.126) & (x > 0.152) & (y > 0.64) & (y < 1.0)
        indices[belt] = target.bones.index("root")
        weights[belt] = [1, 0, 0, 0]
    head = y > (1.451 if scholar else 1.435)
    if scholar:
        head |= (y > 1.388) & (z > -0.075) & (ax < 0.10)
    indices[head] = target.bones.index("head")
    weights[head] = [1, 0, 0, 0]
    # Blend displacement and skin weights over the welded surface to avoid
    # separating UV seams. The field, not the garment detail, is smoothed.
    mat = mat.tocsr().astype("f4")
    mat = mat + mat.T
    mat = diags(1 / np.maximum(1, np.asarray(mat.sum(axis=1)).ravel())) @ mat
    _, ids = np.unique(ri, return_index=True)
    field = (out - p)[ids]
    skin = np.zeros((len(p), len(target.bones)), dtype="f4")
    np.add.at(skin, (np.arange(len(p))[:, None], indices), weights)
    use = np.where(skin.max(axis=0) > 0)[0]
    st = skin[ids][:, use]
    for i in range(7):
        field = 0.25 * field + 0.75 * (mat @ field)
        st = 0.25 * st + 0.75 * (mat @ st)
    refine = (y > 0.63) & (y < (1.36 if scholar else 1.405)) & (ax > 0.09)
    out[refine] = (p + field[ri])[refine]
    best = np.argsort(-st, axis=1)[:, :4]
    sk = np.take_along_axis(st, best, axis=1)
    sel = refine & (sk.sum(axis=1)[ri] > 0.00001)
    indices[sel] = use[best][ri][sel]
    weights[sel] = sk[ri][sel]
    weights /= weights.sum(axis=1)[:, None]
    normal /= np.maximum(1e-8, np.linalg.norm(normal, axis=1)[:, None])
    return {
        "POSITION": out.astype("f4"),
        "NORMAL": normal.astype("f4"),
        "TEXCOORD_0": data["TEXCOORD_0"],
        "JOINTS_0": indices,
        "WEIGHTS_0": weights,
    }, tri[~mask]


def reduce_mesh(directory, data, tri):
    with (directory / "costume.bin").open("wb") as f:
        f.write(struct.pack("<II", len(data["POSITION"]), tri.size))
        for k in ["POSITION", "NORMAL"]:
            f.write(data[k].tobytes())
        f.write(tri.tobytes())
    subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            """
 import {MeshoptSimplifier as S} from 'meshoptimizer'
 import {readFileSync,writeFileSync} from 'node:fs'
 await S.ready
 const buf=readFileSync('costume.bin'), n=buf.readUInt32LE(0), l=buf.readUInt32LE(4)
 const p=new Float32Array(buf.buffer,buf.byteOffset+8,3*n)
 const indices=new Uint32Array(buf.buffer,buf.byteOffset+8+24*n,l)
 const ne=new Float32Array(buf.buffer,buf.byteOffset+8+12*n,3*n)
 const [trimmed,error]=S.simplifyWithAttributes(indices,p,3,ne,3,[.003,.003,.003],null,198000,.006)
 console.log(trimmed.length/3,error)
 writeFileSync('trimmed.bin',trimmed)
 """,
        ],
        cwd=directory,
        check=True,
    )
    refs, idx = np.unique(
        np.fromfile(directory / "trimmed.bin", dtype="u4"), return_inverse=True
    )
    return {k: v[refs] for k, v in data.items()}, idx.astype(
        "u2" if len(refs) < 65536 else "u4"
    )


def write(source, target, path, data, idx):
    h = {k: source.h[k] for k in ["textures", "materials", "images", "samplers"]}
    # Keep the target skeleton for inspection in ordinary GLB viewers.
    if (
        set(target.h["skins"][0]["joints"]) != set(range(163))
        or target.h["nodes"][162]["name"] != "root"
    ):
        raise ValueError("Harbor skeleton changed")
    h.update(
        asset={"version": "2.0", "generator": "NpcSandbox hero-outfit"},
        scene=0,
        scenes=[{"nodes": [162, 163]}],
        nodes=target.h["nodes"][:163] + [{"mesh": 0, "skin": 0, "name": path.stem}],
        skins=[dict(target.h["skins"][0])],
        accessors=[],
        bufferViews=[],
    )
    buf = bytearray()

    def view(chunk):
        h["bufferViews"].append(
            {"buffer": 0, "byteLength": len(chunk), "byteOffset": len(buf)}
        )
        buf.extend(chunk)
        buf.extend(bytes(-len(buf) % 4))
        return len(h["bufferViews"]) - 1

    def acc(a):
        item = {
            "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}[
                a.shape[1] if a.ndim == 2 else 1
            ],
            "count": len(a),
            "bufferView": view(a.tobytes()),
            "componentType": {
                "uint8": 5121,
                "uint16": 5123,
                "uint32": 5125,
                "float32": 5126,
            }[str(a.dtype)],
        }
        if item["type"] == "VEC3":
            item.update(min=a.min(axis=0).tolist(), max=a.max(axis=0).tolist())
        h["accessors"].append(item)
        return len(h["accessors"]) - 1

    h["skins"][0]["inverseBindMatrices"] = acc(
        target.acc(target.h["skins"][0]["inverseBindMatrices"])
    )
    h["meshes"] = [
        {
            "name": path.stem,
            "primitives": [
                {
                    "attributes": {k: acc(v) for k, v in data.items()},
                    "indices": acc(idx),
                    "material": 0,
                }
            ],
        }
    ]
    h["materials"][0]["name"] = path.stem + "Silk"
    for image in h["images"]:
        b = source.h["bufferViews"][image["bufferView"]]
        image["bufferView"] = view(
            source.buf[b["byteOffset"] : b["byteOffset"] + b["byteLength"]]
        )
    h["buffers"] = [{"byteLength": len(buf)}]
    header = json.dumps(h, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    path.write_bytes(
        struct.pack(
            "<4sIII4s", b"glTF", 2, len(header) + len(buf) + 28, len(header), b"JSON"
        )
        + header
        + struct.pack("<I4s", len(buf), b"BIN\0")
        + buf
    )
    print(path, len(buf), len(data["POSITION"]))


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        raise SystemExit("Usage: python review/hero-outfit.py WORK_DIR [OUTPUT_DIR]")
    directory = Path(sys.argv[1]).resolve()
    output = (
        Path(sys.argv[2]).resolve() if len(sys.argv) == 3 else directory / "rebuilt"
    )
    output.mkdir(parents=True, exist_ok=True)
    app = Path(__file__).resolve().parents[1] / "app"
    for scholar, key, base, name, sha in [
        (
            True,
            "kunoichi",
            "HarborScholar",
            "Azurite",
            "34665A2DBFEC597FC0AFDC9B24CF8152D28FDC828E77CEC4378FF84042E0F089",
        ),
        (
            False,
            "samurai",
            "HarborPilot",
            "Cinnabar",
            "9D7873CBDE9425CB9AD664FB479EAB679692FA6BACA11BCE3D686A40D722BECF",
        ),
    ]:
        file = directory / (key + ".glb")
        if hashlib.sha256(file.read_bytes()).hexdigest().upper() != sha:
            raise ValueError("Unexpected source GLB " + key)
        source, target = Model(file), Model(app / "humans" / (base + ".glb"))
        data, tri = remap(source.mesh(), source, target, scholar)
        write(
            source, target, output / (name + ".glb"), *reduce_mesh(directory, data, tri)
        )
