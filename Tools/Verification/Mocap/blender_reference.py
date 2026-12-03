"""从工程根目录用 blender -b --factory-startup --python-exit-code 1 -P 本文件核对 BVH。"""
import csv
import hashlib
import importlib.util
import json
from pathlib import Path

import bpy
from mathutils import Euler

root = Path(__file__).resolve().parents[3]
evidence = root/"Evidence/BvhFormat"
reader_path = next(Path(bpy.utils.resource_path("LOCAL")).rglob("io_anim_bvh/import_bvh.py"))
spec = importlib.util.spec_from_file_location("reference_bvh", reader_path)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
rows = list(csv.reader((evidence/"joints.tsv").read_text("utf-8-sig").splitlines(), delimiter="\t"))
result = []
for filename in dict.fromkeys(r[0] for r in rows):
    folders = [root/"Assets/StreamingAssets/Examples/Motions",evidence,root/"Evidence/MotionSource"]
    source = next(d/filename for d in folders if (d/filename).is_file())
    nodes, frame_time, frame_count = reader.read_bvh(bpy.context,str(source))
    names = list(nodes)
    error_r = error_t = error_o = 0.
    checked = 0
    for name,n,frame,joint,parent,ox,oy,oz,x,y,z,w,px,py,pz in rows:
        if name != filename:
            continue
        node = nodes[joint]
        assert int(n)==frame_count
        assert int(parent)==(names.index(node.parent.name) if node.parent else -1)
        values = node.anim_data[int(frame)+1]
        rotation = Euler(values[3:], node.rot_order_str[::-1]).to_quaternion()
        # 与正式客户端同一坐标，镜像 Z 后 x/y 四元数分量取反。q 与 -q 表示同一旋转。
        target = [-rotation.x,-rotation.y,rotation.z,rotation.w]
        actual = list(map(float,[x,y,z,w]))
        sign = -1 if sum(a*b for a,b in zip(actual,target))<0 else 1
        error_r = max(error_r,*[abs(a-sign*b) for a,b in zip(actual,target)])
        error_t = max(error_t,*[abs(float(a)-b) for a,b in zip([px,py,pz],[values[0],values[1],-values[2]])])
        o = node.rest_head_local
        error_o = max(error_o,*[abs(float(a)-b) for a,b in zip([ox,oy,oz],[o.x,o.y,-o.z])])
        checked += 1
    assert error_r<2e-5 and error_t<.0001 and error_o<.0001,(error_r,error_t,error_o)
    result.append(dict(file=filename,sha256=hashlib.sha256(source.read_bytes()).hexdigest(),joints=len(nodes),
        frames=frame_count,jointSamplesAtFirstAndLastFrames=checked,maxQuaternionComponentError=error_r,
        maxPositionSourceUnitsError=error_t,maxJointOffsetSourceUnitsError=error_o))
report=dict(blender=bpy.app.version_string,reader=str(reader_path),files=result)
(evidence/"Blender端点对照.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf-8")
print(result)
