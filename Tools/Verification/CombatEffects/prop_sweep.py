"""使用普通窗墙资产对照窗洞、擦边、木柱与移动持物，检查结果倒拖可复现。"""
import json,os,runpy,sys,tempfile
from pathlib import Path

tool=Path(__file__).resolve().parent
root=tool.parents[2]
qa=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
v=qa["v"]
out=(root/"Evidence/CombatMeshSweep")
out.mkdir(exist_ok=True,parents=True)
carrier=dict(id="carrier",asset="Shino",position=v(4,0,2),path=[
    dict(frame=0,position=v(3,0,1.5),yaw=0),dict(frame=66,position=v(4.3,0,1.5),yaw=0)])
doc=dict(version=1,title="窗洞与手持道具",fps=24,duration=72,stage=dict(set="Studio"),
    props=[dict(id="window",asset="WindowWall",position=v(8,2,7),scale=v(.7,.65,.95))],
    actors=[dict(id="a",asset="Shino",position=v(0,0,0)),dict(id="b",asset="Sakurada",position=v(5,0,4)),carrier],
    combatCues=[dict(id="c",attacker="a",defender="b",start=0,launch=10,impact=34,recover=49,
                    projectile=True,reach=4,radius=.06,arcHeight=0,aimOffset=v(0,0,0))])
scene=out/"窗墙.director";scene.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
with tempfile.TemporaryDirectory(prefix="CombatPropSweep-") as temp:
    exe=qa["private_player"](root/"Build/Windows/DirectorStudio.exe",Path(temp),
        Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"CombatPropProbe.cs")
    qa["command"](exe,[scene],out/"播放器.log",dict(os.environ,DIRECTOR_PROP_SWEEP=str(out)))
print((out/"道具表面与持物实测.json").read_text("utf-8-sig"))
