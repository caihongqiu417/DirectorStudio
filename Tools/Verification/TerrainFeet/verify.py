"""在独立 Windows Player 内比较两副骨架的脚部蒙皮、腿长与反向跳帧。"""
from pathlib import Path
import json, os, runpy, tempfile
import numpy as np

root=Path(__file__).resolve().parents[3]
tools=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
out=root/"Evidence/TerrainFeet"
out.mkdir(parents=True,exist_ok=True)
v=tools["v"]
actors=[]
for idx,id in enumerate(("Shino","Sakurada")):
    # 两人在同一斜面横向并行，故意让双脚落在不同高度。
    x=-.9+.15*idx
    actors.append(dict(id=id,name=id,asset=id,position=v(x,0,idx*.58-.42),terrainFollow=True,motionMatching=True,
        path=[dict(frame=0,position=v(x,0,idx*.58-.42),yaw=0),dict(frame=24,position=v(x,0,idx*.58+.72),yaw=0)]))
doc=dict(title="双人横坡走位",version=1,duration=26,fps=24,actors=actors,
    stage=dict(set="Terrain",terrain=dict(centerX=0,centerZ=0,width=6,depth=6,baseY=0,relief=0,ridge=0,
                    strokes=[dict(operation="raise",x=0,z=.6,radius=2.4,strength=.8)])),
    shots=[dict(id="shot",name="两双脚",start=0,keys=[dict(frame=0,position=v(-.15,1.05,2.5),aim=v(-.82,.8,0),focal=45,aperture=14,focus=3)])])
project=out/"横坡.director";tools["write"](project,doc)
work=Path(tempfile.mkdtemp(prefix="TerrainFootQA-"))
exe=tools["private_player"](root/"Build/Windows/DirectorStudio.exe",work,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),Path(__file__).resolve().with_name("TerrainFeetProbe.cs"))
data=out/"sample.json"
tools["command"](exe,[project],out/"probe.log",dict(os.environ,FOOT_PROBE_REPORT=str(data)))
rows=json.loads(data.read_text("utf-8-sig"))["rows"];r={(a["mode"],a["actor"],a["side"],a["frame"],a["backwards"]):a for a in rows}
def vec(t):return np.array([t[x] for x in "xyz"])
totals={}
for id in ("Shino","Sakurada"):
    err=[[],[]];flatDelta=seekDelta=lenDelta=0
    for side in ("Left","Right"):
        for f in range(0,25,2):
            a,b,c,d=[r[(k,id,side,f,False)] for k in ("flat-native","flat-fit","slope-native","slope-fit")]
            flatDelta=max(flatDelta,abs(a["soleMin"]-b["soleMin"]))
            for j,row in enumerate([c,d]):err[j].append(abs(row["soleMin"]-a["soleMin"]))
            back=r[("slope-fit",id,side,f,True)]
            for key in ("ankle","knee","hips"):
                seekDelta=max(seekDelta,float(np.linalg.norm(vec(d[key])-vec(back[key]))))
            for key in ("upperLength","lowerLength"):
                lenDelta=max(lenDelta,abs(c[key]-d[key]))
    totals[id]=dict(flatDifferenceMm=flatDelta*1000,reverseSeekMm=seekDelta*1000,legLengthDifferenceMm=lenDelta*1000,
        nativeMeanAbsoluteSoleErrorMm=np.mean(err[0])*1000,correctedMeanAbsoluteSoleErrorMm=np.mean(err[1])*1000)
tools["write"](out/"result.json",totals);print(json.dumps(totals,indent=2))
for result in totals.values():
    assert result["flatDifferenceMm"]<.1 and result["reverseSeekMm"]<.1 and result["legLengthDifferenceMm"]<.2
    assert result["correctedMeanAbsoluteSoleErrorMm"]<result["nativeMeanAbsoluteSoleErrorMm"]*.7
