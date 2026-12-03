"""从发行 FBX 读取眼睛枢轴、虹膜与眼白网格，距离为 Blender 场景米。"""
import bpy, sys, json
import numpy as np
from pathlib import Path
root=Path(__file__).resolve().parents[3];out=Path(sys.argv[sys.argv.index('--')+1])
facts={}
for actor in ["Shino","Sakurada","HarborPilot"]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(root/f"Assets/Resources/Cast/{actor}/{actor}.fbx"))
    arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    eyes=[b for b in arm.data.bones if b.name in ['J_Adj_L_FaceEye','J_Adj_R_FaceEye','eye.L','eye.R']]
    def xyz(v):return list(map(float,v))
    case={b.name:{'pivot':xyz(arm.matrix_world@b.head_local),'end':xyz(arm.matrix_world@b.tail_local),'verts':{}} for b in eyes}
    for o in bpy.context.scene.objects:
        if o.type!='MESH':continue
        for m,slot in enumerate(o.material_slots):
            name=slot.name.lower()
            if not any(s in name for s in ['iris','eyewhite','eyehighlight','eyeball','eye.','sclera']):continue
            ids={v for poly in o.data.polygons if poly.material_index==m for v in poly.vertices}
            data=np.array([xyz(o.matrix_world@o.data.vertices[j].co) for j in sorted(ids)])
            for b in eyes:
                v=case[b.name]
                half=data[data[:,0]*v['pivot'][0]>0]
                if not len(half):continue
                cen=half.mean(0);dist=np.linalg.norm(cen-np.array(v['pivot']))
                v['verts'][slot.name]={'n':len(half),'center':cen.tolist(),'range':(half.max(0)-half.min(0)).tolist(),'pivotDistance':dist}
    facts[actor]=case
out.write_text(json.dumps(facts,ensure_ascii=False,indent=2),encoding='utf8')
