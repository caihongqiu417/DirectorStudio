"""用 Blender 读取发行用 FBX，在 Cheer 的连续 49 个源帧上量衣料边的伸长。"""
import argparse
import json
import sys
from pathlib import Path

import bpy
import numpy as np


def positions(obj):
    coordinates = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", coordinates)
    # 两端都在同一网格，平移对边长没有影响。变换缩放后距离为米。
    return coordinates.reshape(-1, 3) @ np.asarray(obj.matrix_world.to_3x3()).T


def lengths(points, edges):
    return np.linalg.norm(points[edges[:, 1]] - points[edges[:, 0]], axis=1)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("fbx", type=Path)
parser.add_argument("--report", type=Path)
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 24
bpy.ops.import_scene.fbx(filepath=str(args.fbx.resolve()), anim_offset=0.0)
graph = bpy.context.evaluated_depsgraph_get()

# 外褂、衣襟固定在躯干。内袖必须弯曲，在这套衣装和原动作上分别验收。
budgets_mm = {"WrapJacket": 1.0, "SilkLapel": 1.0, "Body": 40.0}
result = {}
for name, maximum_mm in budgets_mm.items():
    obj = bpy.data.objects[name]
    edges = np.array([edge.vertices[:] for edge in obj.data.edges], dtype=np.int32)
    rest = lengths(positions(obj), edges)
    record = {"worstSourceFrame": None, "maxEdgeGrowthMm": 0.0, "boundMm": maximum_mm}
    for frame in range(144, 193):
        bpy.context.scene.frame_set(frame)
        current = lengths(positions(obj.evaluated_get(graph)), edges)
        delta_mm = float((current - rest).max()) * 1000
        if delta_mm > record["maxEdgeGrowthMm"]:
            record.update(worstSourceFrame=frame, maxEdgeGrowthMm=delta_mm)
    result[name] = record

report = json.dumps(result, indent=2)
print(report)
if args.report:
    args.report.write_text(report + "\n", encoding="utf8")
if any(r["maxEdgeGrowthMm"] > r["boundMm"] for r in result.values()):
    raise ValueError("这套衣装在 Cheer 动作中超过已复核的边伸长范围")
