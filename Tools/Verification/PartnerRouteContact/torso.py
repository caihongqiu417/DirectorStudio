"""从私有 Windows Player 读回当前帧的可见躯干三角面，检查调度前后最小间距。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

import numpy as np

TOOL = Path(__file__).resolve().parent
ROOT = TOOL.parents[2]


def torso_gap(first, second, chest_delta):
    # 只要有一条单位轴分开两个投影，任意两三角面之间至少有这么远。
    directions = [chest_delta, chest_delta * [1, 0, 1], *np.eye(3)]
    axes = np.stack([axis / np.linalg.norm(axis) for axis in directions if np.linalg.norm(axis) > 0])
    a = first @ axes.T
    b = second @ axes.T
    return max((b.min(0) - a.max(0)).max(), (a.min(0) - b.max(0)).max(), 0.0)


def overlaps(vertices, triangles):
    from igl.copyleft.cgal import intersect_other

    first, second = vertices
    faces_a, faces_b = triangles
    pairs = intersect_other(first, faces_a, second, faces_b, detect_only=True, first_only=True)[0]
    return len(pairs) > 0


def measure(path):
    rows = []
    with path.open("rb") as binary:
        def read(dtype, count):
            return np.fromfile(binary, dtype=dtype, count=count)

        vertex_counts = []
        triangles = []
        for _ in range(2):
            vertices, indices = read("<i4", 2)
            vertex_counts.append(vertices)
            triangles.append(read("<i4", indices).reshape(-1, 3).astype(np.int64))

        count = int(read("<i4", 1)[0])
        for frame in range(count):
            joints = []
            surfaces = []
            for vertices in vertex_counts:
                joints.append(read("<f4", 15).reshape(5, 3).astype(float))
                surfaces.append(read("<f4", vertices * 3).reshape(-1, 3).astype(float))

            chest_delta = joints[1][0] - joints[0][0]
            palm_delta = joints[1][4] - joints[0][4]
            gap = torso_gap(*surfaces, chest_delta)
            rows.append({
                "f": frame,
                "torsoSeparationLowerMm": round(float(gap) * 1000, 2),
                "torsoIntersects": overlaps(surfaces, triangles) if gap == 0 else False,
                "chestCentersMm": round(float(np.linalg.norm(chest_delta)) * 1000, 2),
                "palmReferenceMm": round(float(np.linalg.norm(palm_delta)) * 1000, 3),
            })
        assert binary.read() == b""
    return {"torsoFaceCount": [len(faces) for faces in triangles], "frames": rows}


def build_player(work, revision, overlay):
    # 编译借用本地安装的 Unity 依赖，测试 DLL 与采样只写进私有目录。
    source = work / "frozen"
    archive = work / "runtime.zip"
    subprocess.run(
        ["git", "archive", "--format=zip", "-o", archive, revision, "Assets/Runtime", "Assets/Art"],
        cwd=ROOT, check=True,
    )
    with ZipFile(archive) as files:
        files.extractall(source)
    if overlay:
        for path in overlay.glob("*.cs"):
            shutil.copy2(path, source / "Assets/Runtime" / path.name)

    library = source / "Library"
    subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", library, ROOT / "Library"], capture_output=True, check=True)
    try:
        build = runpy.run_path(str(TOOL.parent / "PoseTiming/verify.py"))["private_player"]
        build.__globals__["ROOT"] = source
        return build(ROOT / "Build/Windows/DirectorStudio.exe", work, Path("D:/ProgramFiles/Unity6.2/Editor/Data"), TOOL / "RouteGeometryProbe.cs")
    finally:
        library.rmdir()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=TOOL.parent / "PartnerGripRetake/牵引与抵住-手部复拍.directorpack")
    parser.add_argument("--moved", type=Path, default=TOOL / "牵引与抵住-靠近搭档.director")
    parser.add_argument("--revision", default="HEAD")
    parser.add_argument("--runtime-overlay", type=Path, help="在 Git 基准上使用已冻结的候选运行时。")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    output = args.out.resolve()
    output.mkdir(exist_ok=True, parents=True)

    results = {}
    with tempfile.TemporaryDirectory(prefix="DirRouteBody-") as directory:
        work = Path(directory)
        player = build_player(work, args.revision, args.runtime_overlay)
        fixture = work / "actors-and-motions"
        with ZipFile(args.archive) as package:
            package.extractall(fixture)
        project = fixture / "project.director"

        for name in ("original", "moved"):
            if name == "moved":
                shutil.copyfile(args.moved, project)
            geometry = work / (name + ".bin")
            subprocess.run(
                [player, "-batchmode", "-nographics", "-logFile", output / (name + "身体.log"), project],
                cwd=player.parent, env=dict(os.environ, ROUTE_GEOMETRY=str(geometry)), check=True, timeout=280,
            )
            results[name] = measure(geometry)
            rows = results[name]["frames"]
            print(name, "帧数", len(rows), "间距下界 mm", min(r["torsoSeparationLowerMm"] for r in rows), flush=True)

    (output / "躯干与掌垫实测.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), "utf8")


if __name__ == "__main__":
    main()
