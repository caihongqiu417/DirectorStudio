"""从 1280×800 的 Windows 工作台点入战斗编辑，在真实曲线控件上拖点后保存、撤销与重做。"""
from pathlib import Path
import json,runpy,shutil,subprocess,sys,tempfile,time
import cv2
import numpy as np
from PIL import Image

tool=Path(__file__).resolve().parent
root=tool.parents[2]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import start,close,click

def read(path):
    return json.loads(path.read_text("utf-8-sig"))

with tempfile.TemporaryDirectory(prefix="DirectorCombatTimingUI-") as tmp:
    folder=Path(tmp)
    if len(sys.argv)>1:
        exe=Path(sys.argv[1]).resolve()
    else:
        helper=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
        exe=helper["private_player"](root/"Build/Windows/DirectorStudio.exe",folder,Path("D:/ProgramFiles/Unity6.2/Editor/Data"),
                                     tool/"CombatPerformanceProbe.cs")
        data=exe.parent/"DirectorStudio_Data/StreamingAssets/Examples/Motions"
        data.mkdir(exist_ok=True,parents=True)
        shutil.copyfile(root/"Assets/StreamingAssets/Examples/Motions/combat.json",data/"combat.json")
    base=root/"Evidence/CombatLibrary/时机";out=root/"Evidence/CombatTimingWindow";out.mkdir(parents=True,exist_ok=True)
    source=folder/"scene.director";shutil.copyfile(base/"时机回读.director",source)
    for name in ["Motions","Models"]:shutil.copytree(base/name,folder/name)
    original=read(source)
    run,win=start(exe,source,out/"窗口复查.log")
    try:
        def drag(x,y,tx,ty):
            subprocess.run([sys.executable,str(root/"Tools/Verification/Wrist/window.py"),str(run.pid),"drag",
                            str(x),str(y),str(tx),str(ty)],check=True)
        # 从客户端实拍中定位文字，折叠栏增加新入口时无需改写固定纵坐标。
        sheet=Image.open(tool/"控件定位.png").convert("L")
        def locate(index,width,height):
            template=np.asarray(sheet.crop((0,index*30,width,index*30+height)))
            shot=out/"定位.png";win.capture(shot)
            panel=np.asarray(Image.open(shot).convert("L"))[:,1000:]
            scores=cv2.matchTemplate(panel,template,cv2.TM_CCOEFF_NORMED)
            _,score,_,point=cv2.minMaxLoc(scores)
            return (1000+point[0]+width//2,point[1]+height//2) if score>.70 else None
        def seek_label(index,width,height):
            for i in range(3):
                point=locate(index,width,height)
                if point:return point
                drag(1260,180,1260,780)
            raise AssertionError("没找到属性面板控件 "+str(index))
        click(win,92,285)
        click(win,*seek_label(0,212,21))
        click(win,*seek_label(1,183,23))
        click(win,320,657)
        _,axis_y=seek_label(2,211,23);win.capture(out/"拖前.png")
        before=original["combatCues"][0]["attackTiming"]["timing"][0]
        x=round(1020+222*before["time"]);y=round(axis_y-23-107*before["source"])
        drag(x,y,x-44,y-36);click(win,941,29);win.capture(out/"拖后.png")
        changed=read(source)
        def point(scene): return scene["combatCues"][0]["attackTiming"]["timing"][0]
        assert abs(point(changed)["time"]-point(original)["time"])>.10
        assert abs(point(changed)["source"]-point(original)["source"])>.15
        assert original["actors"]==changed["actors"]
        click(win,666,29);click(win,941,29)
        assert read(source)["combatCues"]==original["combatCues"]
        click(win,730,29);click(win,941,29);assert read(source)==changed
        print("COMBAT_TIMING_WINDOW_PASS",point(original),point(changed))
    finally:close(run,win)
