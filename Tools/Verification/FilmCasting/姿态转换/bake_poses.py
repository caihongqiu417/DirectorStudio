"""Blender 后台，把指定绑定的动作在指定帧求值为静态部件上的相对形态键。"""
import argparse
import hashlib
import json
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix


def array(collection,attr,count,dtype):
    values=np.empty(count,dtype=dtype)
    collection.foreach_get(attr,values)
    return values


def topology(mesh):
    h=hashlib.sha256()
    for values in [array(mesh.polygons,"loop_total",len(mesh.polygons),np.int32),
                   array(mesh.loops,"vertex_index",len(mesh.loops),np.int32),
                   array(mesh.polygons,"material_index",len(mesh.polygons),np.int32)]:
        h.update(values.tobytes())
    return len(mesh.vertices),h.hexdigest()


def capture(source,spec,frame,action=None,slot=None):
    # 独立重开，前一姿势修改过的自定义控制器或非关键帧骨骼不能落入下一次求值。
    bpy.ops.wm.open_mainfile(filepath=str(source),use_scripts=False)
    rig=bpy.data.objects[spec["rig"]]
    animation=rig.animation_data_create()
    animation.action=None
    for track in animation.nla_tracks:track.mute=True
    for bone in rig.pose.bones:bone.matrix_basis=Matrix.Identity(4)
    if action:
        clip=bpy.data.actions[action]
        animation.action=clip
        valid=[s for s in clip.slots if s.target_id_type=="OBJECT" and (not slot or s.identifier==slot)]
        if len(valid)!=1:raise ValueError(f"{action}: 需指定唯一的对象动作槽")
        animation.action_slot=valid[0]
    bpy.context.scene.frame_set(frame)
    deps=bpy.context.evaluated_depsgraph_get()
    snap={}
    for name in spec["meshes"]:
        ob=bpy.data.objects[name]
        if ob.type!="MESH":raise ValueError(name+" 必须是网格")
        ev=ob.evaluated_get(deps);mesh=ev.data
        snap[name]=(topology(mesh),array(mesh.vertices,"co",len(mesh.vertices)*3,np.float32).reshape(-1,3),
                    np.array(ev.matrix_world),[s.material.name if s.material else "" for s in ev.material_slots])
    return snap


def make_material(name,style,folder):
    mat=bpy.data.materials.new("验证材质 "+name);mat.use_nodes=True
    out=mat.node_tree.nodes.get("Principled BSDF");out.inputs["Base Color"].default_value=(*style.get("color",[.55,.52,.49]),1)
    out.inputs["Roughness"].default_value=style.get("roughness",.66)
    if "image" in style:
        node=mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image=bpy.data.images.load(str((folder/style["image"]).resolve()),check_existing=True)
        mat.node_tree.links.new(node.outputs["Color"],out.inputs["Base Color"])
    return mat


def bake(source,recipe,destination,report_path):
    spec=json.loads(recipe.read_text("utf8"))
    poses=spec.get("poses",[])
    if len({s["name"] for s in poses})!=len(poses):raise ValueError("形态名需唯一")
    neutral=capture(source,spec,spec.get("neutralFrame",1))
    observations={};targets={}
    for pose in poses:
        sample=capture(source,spec,pose.get("frame",1),pose["action"],pose.get("slot"))
        targets[pose["name"]]={};observations[pose["name"]]={}
        for name in spec["meshes"]:
            signature,base,world,_=neutral[name];sig,co,pose_world,_=sample[name]
            if signature!=sig:raise ValueError(name+" 的顶点数、面环、顶点序号或材质分配随姿势改变")
            # 蒙皮、约束和对象刚体位移先在作者场景求值，再把坐标还原至同一中立部件局部空间。
            change=np.linalg.solve(world,pose_world)
            local=(co@change[:3,:3].T+change[:3,3]).astype(np.float32)
            targets[pose["name"]][name]=local
            moved=np.linalg.norm((local-base)@world[:3,:3].T,axis=1)
            observations[pose["name"]][name]=dict(vertices=len(co),maxWorldUnits=float(moved.max()),changedOverOneMillionthUnit=int((moved>1e-6).sum()))
    capture(source,spec,spec.get("neutralFrame",1))
    deps=bpy.context.evaluated_depsgraph_get()
    if bpy.context.mode!="OBJECT":bpy.ops.object.mode_set(mode="OBJECT")
    for ob in bpy.context.view_layer.objects:ob.select_set(False)
    materials={k:make_material(k,v,recipe.parent) for k,v in spec.get("materials",{}).items()}
    fallback=make_material("中性灰",{},recipe.parent)
    export_objects=[]
    for name in spec["meshes"]:
        original=bpy.data.objects[name];ev=original.evaluated_get(deps)
        mesh=bpy.data.meshes.new_from_object(ev,preserve_all_data_layers=True,depsgraph=deps)
        signature,base,world,slots=neutral[name]
        ob=bpy.data.objects.new(name+" baked",mesh);bpy.context.scene.collection.objects.link(ob)
        ob.matrix_world=Matrix(world.tolist());export_objects.append(ob)
        assignments=array(mesh.polygons,"material_index",len(mesh.polygons),np.int32)
        mesh.materials.clear()
        for material_name in slots or [""]:mesh.materials.append(materials.get(material_name,fallback))
        mesh.polygons.foreach_set("material_index",assignments)
        if mesh.uv_layers:
            chosen=mesh.uv_layers.get(spec.get("uv",{}).get(name,mesh.uv_layers[0].name))
            if not chosen:raise ValueError(name+" 的 UV 不存在")
            chosen.active_render=True;mesh.uv_layers.active=chosen
        ob.shape_key_add(name="Basis")
        for pose in poses:
            dest=targets[pose["name"]][name]
            if np.max(np.abs(dest-base))<1e-7:continue
            key=ob.shape_key_add(name=pose["name"])
            key.data.foreach_set("co",dest.reshape(-1))
    # 仅导出新做的静态部件。原角色和动作库仍在 Blender 的未保存内存场景，不进入 GLB。
    for ob in export_objects:ob.select_set(True)
    bpy.context.view_layer.objects.active=export_objects[0]
    bpy.ops.export_scene.gltf(filepath=str(destination),export_format="GLB",use_selection=True,export_animations=False,
                             export_skins=False,export_morph=True,export_morph_normal=True,export_extras=True,
                             export_copyright=spec.get("credit",""))
    report=dict(source=source.name,sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                unitScale=bpy.context.scene.unit_settings.scale_length,glbSha256=hashlib.sha256(destination.read_bytes()).hexdigest(),
                blender=bpy.app.version_string,sourceMeshes=spec["meshes"],poses=observations,
                topology={k:dict(vertices=v[0][0],meshTopologySha256=v[0][1]) for k,v in neutral.items()})
    report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf8")


p=argparse.ArgumentParser(description=__doc__);p.add_argument("source",type=Path);p.add_argument("recipe",type=Path)
p.add_argument("glb",type=Path);p.add_argument("report",type=Path)
args=p.parse_args(sys.argv[sys.argv.index("--")+1:]);bake(*(v.resolve() for v in (args.source,args.recipe,args.glb,args.report)))
