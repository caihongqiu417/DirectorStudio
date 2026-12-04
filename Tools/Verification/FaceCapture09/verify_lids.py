"""读 VRM 原作者的 mesh/node 绑定，匿名化两个模型，在独立 Player 复核左右眼与有限区间改演。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import runpy
import struct
import tempfile
from uuid import uuid4

ROOT=Path(__file__).resolve().parents[3]


def make_actor(model,folder,modern,restricted):
    data=model.read_bytes()
    size=struct.unpack_from("<I",data,12)[0]
    doc=json.loads(data[20:20+size])
    if modern:
        expressions=doc["extensions"]["VRMC_vrm"]["expressions"]["preset"]
        left,right=[expressions[k] for k in ("blinkLeft","blinkRight")]
        lb,rb=[v["morphTargetBinds"][0] for v in (left,right)]
        mesh=doc["nodes"][lb["node"]]["mesh"]
        if restricted:
            left["isBinary"]=True
            rb["weight"]=.35
    else:
        expressions={v["presetName"]:v for v in doc["extensions"]["VRM"]["blendShapeMaster"]["blendShapeGroups"]}
        lb,rb=[expressions[k]["binds"][0] for k in ("blink_l","blink_r")]
        mesh=lb["mesh"]
    face=doc["meshes"][mesh]
    count=len(face["primitives"][0]["targets"])
    aliases=[uuid4().hex for _ in range(count)]
    face.setdefault("extras",{})["targetNames"]=aliases
    for primitive in face["primitives"]:
        if primitive.get("extras",{}).get("targetNames"):
            primitive["extras"]["targetNames"]=aliases
    header=json.dumps(doc,ensure_ascii=False,separators=(",",":")).encode()
    header+=b" "*(-len(header)%4)
    tail=data[20+size:]
    glb=struct.pack("<4sIII4s",b"glTF",2,len(header)+len(tail)+20,len(header),b"JSON")+header+tail
    hash_name=hashlib.sha256(glb).hexdigest()
    models=folder/"Models";models.mkdir(parents=True,exist_ok=True)
    (models/(hash_name+".glb")).write_bytes(glb)
    asset="castglb:"+hash_name
    project=dict(version=1,title="眼睑试镜",duration=36,fps=24,actors=[dict(id=uuid4().hex,asset=asset,name="演员")],
                 importedCast=[dict(asset=asset,name="匿名形态",scale=1)],stage=dict(set="Studio"))
    scene=folder/"眼睑.director";scene.write_text(json.dumps(project,ensure_ascii=False),"utf8")
    return scene,["",""] if restricted else [aliases[lb["index"]],aliases[rb["index"]]]


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    for field in ("original_vrm0","original_vrm1","player","out"):
        cli.add_argument(field,type=Path)
    cli.add_argument("--unity",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    args=cli.parse_args()
    qa=runpy.run_path(str(ROOT/"Tools/Verification/PoseTiming/verify.py"))
    temp=Path(tempfile.mkdtemp(prefix="FaceRetake09-"))
    probe=qa["private_player"](args.player.resolve(),temp,args.unity,Path(__file__).with_name("FaceRetakeProbe.cs").resolve())
    out=args.out.resolve()
    result=[]
    for name,model,modern,restricted in (("VRM0",args.original_vrm0,False,False),
             ("VRM1",args.original_vrm1,True,False),("开关与部分权重",args.original_vrm1,True,True)):
        folder=out/name
        scene,expect=make_actor(model.resolve(),folder,modern,restricted)
        report=folder/"实测.json"
        qa["command"](probe,[scene],folder/"Player.log",dict(os.environ,DIRECTOR_RETAKE_PROOF=str(report)))
        got=json.loads(report.read_text("utf8"))
        assert [got["left"],got["right"]]==expect and got["valuesChecked"]>80,(expect,got)
        result.append(dict(case=name,expected=expect,actual=got,sourceHash=hashlib.sha256(model.read_bytes()).hexdigest()))
    (out/"左右眼与改演复核.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),"utf8")
    print(json.dumps(result,ensure_ascii=False))
