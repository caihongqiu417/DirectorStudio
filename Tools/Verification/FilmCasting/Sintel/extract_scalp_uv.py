import bpy, numpy as np
from pathlib import Path
import sys

q = Path(sys.argv[-1])
o = bpy.data.objects["GEO-body"]
if o.name not in bpy.context.scene.collection.objects:
    bpy.context.scene.collection.objects.link(o)
for m in o.modifiers:
    if m.type in ("SUBSURF", "MULTIRES"):
        m.show_viewport = True
        m.levels = 1
bpy.context.view_layer.update()
e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
me = e.to_mesh(
    preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get()
)
print("UV", [(uv.name, uv.active_render) for uv in me.uv_layers])
me.calc_loop_triangles()
tris = [
    t for t in me.loop_triangles if min(me.vertices[i].co.z for i in t.vertices) > 1.42
]
uvs = {
    uv.name: np.asarray(
        [[list(uv.data[i].uv) for i in t.loops] for t in tris], dtype="f"
    )
    for uv in me.uv_layers
}
np.savez(q / "head-uv.npz", **uvs)
