"""从演员正常的走位轨在 Windows Player 复查台阶、真实接触面和选择的 BVH。"""
from pathlib import Path
import json,os,runpy,shutil,tempfile
tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/WalkSurface"
out.mkdir(exist_ok=True,parents=True)
check=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
v=check["v"]
with tempfile.TemporaryDirectory(prefix="DirectorWalkable-") as tmp:
    p=Path(tmp)
    model=root/"Assets/StreamingAssets/Casting/Einar/Einar.glb"
    preset=json.loads(model.with_suffix(".json").read_text("utf8"))
    (p/"Models").mkdir();shutil.copyfile(model,p/"Models"/(preset["asset"][8:]+".glb"))
    bank=root/"Assets/StreamingAssets/Locomotion";catalog=json.loads((bank/"catalog.json").read_text("utf8"));(p/"Motions").mkdir()
    motions=[]
    for m in catalog["motions"]:
        motions.append({**m,"joints":catalog["joints"]})
        shutil.copyfile(bank/m["file"],p/"Motions"/(m["asset"][4:]+".bvh"))
    scene=dict(title="木阶与板缝",duration=60,fps=24,importedCast=[preset],importedMotions=motions,
               stage=dict(set="Studio"),actors=[dict(id="einar",asset=preset["asset"],terrainFollow=True,motionMatching=True,
                    path=[dict(frame=0,position=v(.1,0,-1.4)),dict(frame=48,position=v(.1,0,.7))])],
               props=[dict(id="deck",name="木阶",asset="FloorTile",position=v(0,.24,0),scale=v(1,1,.65),walkSurface=True)])
    source=p/"木阶.director";check["write"](source,scene)
    exe=check["private_player"](root/"Build/Windows/DirectorStudio.exe",p,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"WalkSurfaceProbe.cs")
    check["command"](exe,[source],out/"Player.log",dict(os.environ,DIRECTOR_WALK_SURFACE=str(out)))
assert "WALK_SURFACE_PASS" in (out/"Player.log").read_text("utf-8-sig")
print((out/"模块实测.txt").read_text("utf-8-sig"))
