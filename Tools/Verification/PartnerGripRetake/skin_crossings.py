"""在独立后台 Player 上逐帧测两名演员的右手表面。需 NumPy 与 libigl 2.6.3。"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import struct
import subprocess
import tempfile
from zipfile import ZipFile

import numpy as np
import igl
from igl.copyleft.cgal import intersect_other

TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[2]
SURFACE = TOOL.parent / "SurfaceGrip" / "GripProbe.cs"
STOCK = ROOT / "Build/Windows/DirectorStudio.exe"


def build_probe(work, revision, overlay):
    # 直接沿用 SurfaceGrip 对演员手腕、五指各三节的权重映射，保持与旧的罗盘测量相同的选区。
    old = SURFACE.read_text("utf-8-sig")
    roles = old[old.index("public sealed partial class StagePlayback") : old.index("// 独立 Player")]
    probe = (TOOL / "PartnerHandsProbe.cs").read_text("utf-8-sig")
    combined = work / "PartnerHandsProbe.cs"
    qa = runpy.run_path(str(TOOL.parent / "PoseTiming/verify.py"))
    private_player = qa["private_player"]
    source = work / "frozen"
    if revision:
        archive = work / "code.zip"
        subprocess.run(
            ["git", "archive", "--format=zip", "-o", archive, revision, "Assets/Runtime", "Assets/Art"],
            cwd=ROOT,
            check=True,
        )
        with ZipFile(archive) as package:
            package.extractall(source)
    else:
        # 将候选源码一次性复制到本次测试目录，后续编辑不会改变已经在测的版本。
        for group in ("Assets/Runtime", "Assets/Art"):
            target = source / group
            target.mkdir(parents=True)
            for file in (ROOT / group).glob("*.cs"):
                shutil.copyfile(file, target / file.name)
    runtime = source / "Assets/Runtime"
    if overlay:
        for file in overlay.glob("*.cs"):
            shutil.copyfile(file, runtime / file.name)
    use_weights = "bool rendered=false" in (runtime / "PalmSurface.cs").read_text("utf-8-sig")
    define = "#define QA_RENDER_SKIN_WEIGHTS\n" if use_weights else ""
    combined.write_text(define + "using System.Reflection;\n" + probe + "\n" + roles, "utf8")
    sources = {
        name: hashlib.sha256((source / "Assets/Runtime" / name).read_bytes()).hexdigest()
        for name in (
            "StagePlayback.Contact.cs",
            "ActorHandGrip.Surface.cs",
            "ActorHandGrip.PartnerSurface.cs",
            "ActorHandGrip.cs",
            "PalmSurface.cs",
            "PropMeshSurface.cs",
        )
        if (runtime / name).is_file()
    }
    library = source / "Library"
    subprocess.run(
        ["cmd.exe", "/d", "/c", "mklink", "/J", library, ROOT / "Library"],
        check=True,
        capture_output=True,
    )
    try:
        private_player.__globals__["ROOT"] = source
        return private_player(
            STOCK, work, Path("D:/ProgramFiles/Unity6.2/Editor/Data"), combined
        ), sources
    finally:
        library.rmdir()


def read_int(file):
    return struct.unpack("<i", file.read(4))[0]


def read_string(file):
    length = 0
    shift = 0
    while True:
        byte = file.read(1)[0]
        length |= (byte & 127) << shift
        if byte < 128:
            return file.read(length).decode("utf8")
        shift += 7


def read_hand(file):
    parts = []
    for _ in range(read_int(file)):
        name = read_string(file)
        vertices, indices = read_int(file), read_int(file)
        roles = np.frombuffer(file.read(vertices), dtype="u1")
        faces = np.frombuffer(file.read(indices * 4), dtype="<i4").astype(np.int64).reshape(-1, 3)
        parts.append((name, roles, faces))
    return parts


def read_pose(file, hand):
    result = []
    for _, roles, _ in hand:
        data = file.read(len(roles) * 12)
        result.append(np.frombuffer(data, dtype="<f4").astype("d").reshape(-1, 3))
    return result


def regions(roles, faces):
    # 记一张相交面的三顶点上出现哪些主导区域，跨指节边界可同时计入两个区。
    return sorted({role_name(role) for role in np.unique(roles[faces])})


def merged_faces(hand):
    offset = 0
    faces = []
    for _, roles, triangles in hand:
        faces.append(triangles + offset)
        offset += len(roles)
    return np.concatenate(faces)


def role_name(role):
    return ["掌腕", "拇指", "食指", "中指", "无名指", "小指"][(int(role) + 2) // 3]


def palm_gap(va, fa, vb, fb, quadrature):
    # 每个小三角形的最长边不超过 1.5 mm，面上任一点至其重心至多 1.0 mm。
    step = 0.0015
    crossing = len(intersect_other(va, fa, vb, fb, detect_only=True, first_only=True)[0]) > 0
    closest = []
    near_area = []
    for v, f, target, faces in ((va, fa, vb, fb), (vb, fb, va, fa)):
        points, area, _, _ = quadrature(v[f], step)
        distances = igl.point_mesh_squared_distance(points, target, faces)[0]
        closest.append(float(np.sqrt(distances.min()) * 1000))
        near_area.append(round(float(area[distances <= 0.002**2].sum() / area.sum() * 100), 3))
    # 定向重心距离的上界来自实测采样；由最长边给出的覆盖半径对两侧分别成立。
    lower = max(0, max(closest) - 2 / 3 * step * 1000)
    return dict(
        distanceLowerMm=0 if crossing else float(np.floor(lower * 1000) / 1000),
        distanceUpperMm=0 if crossing else float(np.ceil(min(closest) * 1000) / 1000),
        crosses=crossing,
        areaWithin2mmPercent=near_area,
    )


def nearest_vertex_face(source, target, faces, source_roles, target_roles):
    distances, triangle, _ = igl.point_mesh_squared_distance(source, target, faces)
    index = int(np.argmin(distances))
    face = faces[int(triangle[index])]
    return (
        round(float(np.sqrt(distances[index]) * 1000), 4),
        [role_name(source_roles[index]), sorted({role_name(role) for role in target_roles[face]})],
    )


def joint_poses(samples, previous, prior_step):
    joints = {}
    steps = {}
    for name, pose in zip(
        (
            "Einar.wrist",
            "Einar.forearm",
            "Einar.shoulder",
            "Sintel.wrist",
            "Sintel.forearm",
            "Sintel.shoulder",
        ),
        samples,
    ):
        position, rotation = pose[:3], pose[3:]
        joint = dict(worldM=position.round(7).tolist(), worldQuaternion=rotation.round(7).tolist())
        if previous is not None:
            prev_pos = np.array(previous[name]["worldM"])
            prev_rot = np.array(previous[name]["worldQuaternion"])
            step = 1000 * (position - prev_pos)
            joint["travelMm"] = round(float(np.linalg.norm(step)), 3)
            dot = np.dot(rotation, prev_rot) / (np.linalg.norm(rotation) * np.linalg.norm(prev_rot))
            joint["turnDeg"] = round(float(2 * np.degrees(np.arccos(np.clip(abs(dot), 0, 1)))), 4)
            if prior_step:
                joint["changeInStepMm"] = round(float(np.linalg.norm(step - prior_step[name])), 3)
            steps[name] = step
        joints[name] = joint
    return joints, steps


def movement_change(baseline, candidate):
    if baseline["projectSha256"] != candidate["projectSha256"]:
        raise ValueError("跨版本腕肘比较需要字节相同的工程。")
    original = baseline["frames"]
    new = candidate["frames"]
    result = {}
    for joint in original[0]["joints"]:
        before = np.array([r["joints"][joint]["worldM"] for r in original])
        after = np.array([r["joints"][joint]["worldM"] for r in new])
        correction = (after - before) * 1000
        stats = {}
        for order, key in enumerate(
            ("displacementMm", "changeOfCorrectionMmPerFrame", "secondDifferenceMmPerFrame2")
        ):
            magnitude = np.linalg.norm(np.diff(correction, n=order, axis=0), axis=1)
            which = int(magnitude.argmax())
            stats[key] = dict(value=round(float(magnitude[which]), 3), frame=new[which + order]["frame"])
        result[joint] = stats
    return result


def measure(path):
    with path.open("rb") as data:
        left_with_pad, right_with_pad = read_hand(data), read_hand(data)
        left, right = left_with_pad[:-1], right_with_pad[:-1]
        pads = [left_with_pad[-1], right_with_pad[-1]]
        bary = np.frombuffer(data.read(24), dtype="<f4").astype("d").reshape(2, 3)
        all_left, all_right = merged_faces(left), merged_faces(right)
        quadrature = runpy.run_path(str(SURFACE.with_name("measure.py")))["quadrature"]
        left_roles, right_roles = [np.concatenate([r for _, r, _ in hand]) for hand in (left, right)]
        frames = read_int(data)
        rows = []
        previous = prior_step = None
        for frame in range(frames):
            samples = np.frombuffer(data.read(6 * 7 * 4), dtype="<f4").astype("d").reshape(6, 7)
            joints, prior_step = joint_poses(samples, previous, prior_step)
            previous = joints
            anchors = np.frombuffer(data.read(2 * 3 * 4), dtype="<f4").astype("d").reshape(2, 3)
            anchor_gap = (
                round(float(np.linalg.norm(anchors[0] - anchors[1]) * 1000), 3)
                if np.isfinite(anchors).all()
                else None
            )
            reference_points = np.frombuffer(data.read(24), dtype="<f4").astype("d").reshape(2, 3)
            a_with_pad, b_with_pad = read_pose(data, left_with_pad), read_pose(data, right_with_pad)
            a, b = a_with_pad[:-1], b_with_pad[:-1]
            va, vb = np.concatenate(a), np.concatenate(b)
            pad_points = [a_with_pad[-1], b_with_pad[-1]]
            seed_points = [
                coeff @ points[pad[2][0]] for coeff, points, pad in zip(bary, pad_points, pads)
            ]
            middle = palm_gap(pad_points[0], pads[0][2], pad_points[1], pads[1][2], quadrature)
            middle["bakedReferencePointSeparationMm"] = round(
                float(np.linalg.norm(seed_points[0] - seed_points[1]) * 1000), 4
            )
            middle["bakedPointToManualSkinningMm"] = [
                round(float(np.linalg.norm(v - ref) * 1000), 4)
                for v, ref in zip(seed_points, reference_points)
            ]
            wrist, elbow, shoulder = samples[:3, :3]
            target = seed_points[1]
            vector = target - shoulder
            upper = np.linalg.norm(elbow - shoulder)
            forearm = np.linalg.norm(wrist - elbow)
            hand = np.linalg.norm(pad_points[0] - wrist, axis=1).max()
            target_patch_distance = np.sqrt(
                igl.point_mesh_squared_distance(shoulder.reshape(1, 3), pad_points[1], pads[1][2])[0][0]
            )
            reach = dict(
                shoulderWorldM=shoulder.round(7).tolist(),
                receiverPadWorldM=target.round(7).tolist(),
                shoulderToReceiverPadM=vector.round(7).tolist(),
                upperArmMm=round(upper * 1000, 3),
                forearmMm=round(forearm * 1000, 3),
                wristToOuterPadMm=round(hand * 1000, 3),
                shoulderToReceiverPadMm=round(np.linalg.norm(vector) * 1000, 3),
                shoulderToReceiverPatchMm=round(target_patch_distance * 1000, 3),
                receiverPatchShortfallLowerMm=max(
                    0, round((target_patch_distance - upper - forearm - hand) * 1000, 3)
                ),
            )
            hits = []
            gap = np.inf
            for (an, ar, af), av in zip(left, a):
                for (bn, br, bf), bv in zip(right, b):
                    separation = np.maximum(0, np.maximum(av.min(0) - bv.max(0), bv.min(0) - av.max(0)))
                    if separation.any():
                        gap = min(gap, np.linalg.norm(separation))
                        continue
                    gap = 0.0
                    pairs = intersect_other(av, af, bv, bf, detect_only=True, first_only=False)[0]
                    if pairs.size:
                        hits.append(
                            dict(
                                materials=[an, bn],
                                pairs=len(pairs),
                                regions=[regions(ar, af[pairs[:, 0]]), regions(br, bf[pairs[:, 1]])],
                            )
                        )
            # 相交时真实最短距离正是零；分离时，两侧顶点至对手三角面分别给出可复验的上界。
            upper = [0.0, 0.0]
            nearest = []
            if not hits:
                distances = [
                    nearest_vertex_face(va, vb, all_right, left_roles, right_roles),
                    nearest_vertex_face(vb, va, all_left, right_roles, left_roles),
                ]
                upper = [distance for distance, _ in distances]
                nearest = [labels for _, labels in distances]
            rows.append(
                dict(
                    frame=frame,
                    pairs=sum(hit["pairs"] for hit in hits),
                    crossings=hits,
                    boxGapLowerBoundMm=round(float(gap) * 1000, 3),
                    surfaceGapUpperBoundMm=min(upper),
                    directionalGapUpperBoundsMm=upper,
                    directionalNearestRegions=nearest,
                    middlePalms=middle,
                    reach=reach,
                    calibratedPalmAnchorSeparationMm=anchor_gap,
                    joints=joints,
                )
            )
        assert not data.read(1)

    surfaces = [
        [dict(material=n, triangles=len(f), vertices=len(r), regions=regions(r, f)) for n, r, f in hand]
        for hand in (left, right)
    ]
    pad_meta = [
        dict(
            material=name,
            triangles=len(faces),
            radiusMm=12,
            seed="original calibrated bind-pose face and barycentric coordinates",
        )
        for name, _, faces in pads
    ]
    return dict(frames=rows, surfaces=surfaces, palmPatches=pad_meta)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original", type=Path, default=TOOL / "03原版工作台保存.director")
    parser.add_argument("--retake", type=Path, default=TOOL / "牵引与抵住-手部复拍.directorpack")
    parser.add_argument(
        "--asset-pack", type=Path, help="测试另存的 .director 时使用的模型和动捕包。默认采用原复拍包。"
    )
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument(
        "--only-retake", action="store_true", help="只测有接触的工程，复用前次未编辑原片的证据。"
    )
    parser.add_argument("--revision", help="冻结版的 Git 源码提交。省略时测当前工作树中的候选实现。")
    parser.add_argument(
        "--runtime-overlay",
        type=Path,
        help="覆盖基准源码中指定的运行时 .cs 文件，用于重测已存档的候选。",
    )
    parser.add_argument(
        "--baseline-report", type=Path, help="选填。与冻结版逐帧比较相同演员、同一工程的腕肘修正。"
    )
    args = parser.parse_args()
    asset_pack = args.asset_pack or (
        args.retake
        if args.retake.suffix == ".directorpack"
        else TOOL / "牵引与抵住-手部复拍.directorpack"
    )
    output = args.out.resolve()
    output.mkdir(exist_ok=True, parents=True)
    result = {
        "revision": args.revision or "working tree",
        "fps": 24,
        "palmMethod": "The original calibrated triangle is found by the three bind-space positions and exact bone weights on the calibrated submesh. At frame zero, its barycentric point on BakeMesh defines a 12 mm neighbourhood of triangle centres with dot(normal,seedNormal)>0.30. These same faces are sampled through time. Both directions use triangle subdivisions with maximum edge 1.5 mm. Every surface point is within 1.0 mm of a measured centroid. Intersecting patches have exact zero distance. Area percentages are quadrature estimates at 2 mm. Real-time palm anchors, QA manual skinning, and baked barycentric points are recorded separately.",
        "method": "Private Windows Player, BakeMesh(false) + localToWorldMatrix. CGAL crossing face pairs among skin/glove right-hand triangles with all three vertices at least 0.5 weighted to wrist/fingers. Open surface patches have no signed penetration depth. For separated meshes, directional nearest vertex-to-face distances bound the global surface gap from above, and separation of axis-aligned part boxes bounds it from below. Crossing patches have true minimum distance zero. Joint travel is in mm/frame, turn in degrees/frame and changeInStepMm is the magnitude of the second position difference in mm/frame squared.",
    }
    baseline = json.loads(args.baseline_report.read_text("utf8")) if args.baseline_report else None
    with tempfile.TemporaryDirectory(prefix="PartnerHandsSkin-") as tmp:
        work = Path(tmp)
        player, result["surfaceSourceSha256"] = build_probe(work, args.revision, args.runtime_overlay)
        cases = (
            [("retake", args.retake)]
            if args.only_retake
            else [("original", args.original), ("retake", args.retake)]
        )
        for name, archive in cases:
            folder = work / name
            # 两个工程使用相同的演员和动捕，可让原版工程直接引用复拍包解出的四份资源。
            with ZipFile(asset_pack if archive.suffix == ".director" else archive) as package:
                package.extractall(folder)
            if archive.suffix == ".director":
                shutil.copyfile(archive, folder / "project.director")
            geometry = work / (name + ".bin")
            log = output / (name + "-skin.log")
            cmd = [
                str(player),
                "-batchmode",
                "-nographics",
                "-logFile",
                str(log),
                str(folder / "project.director"),
            ]
            subprocess.run(
                cmd,
                check=True,
                timeout=240,
                cwd=player.parent,
                env=dict(os.environ, PARTNER_HANDS=str(geometry)),
            )
            result[name] = measure(geometry)
            result[name]["projectSha256"] = hashlib.sha256(
                (folder / "project.director").read_bytes()
            ).hexdigest()
            if baseline:
                result[name]["movementChangeFromBaseline"] = movement_change(
                    baseline[name], result[name]
                )
            selected = [row["frame"] for row in result[name]["frames"] if row["pairs"]]
            print(name, len(selected), "intersecting frames", selected, flush=True)
            (output / "逐帧右手蒙皮相交.json").write_text(
                json.dumps(result, ensure_ascii=False, indent=2), "utf8"
            )


if __name__ == "__main__":
    main()
