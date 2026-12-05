"""从 1280×800 的 Windows 工作台点入战斗编辑，在真实曲线控件上拖点后保存、撤销与重做。"""
from pathlib import Path
import json,runpy,shutil,subprocess,sys,tempfile,time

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
        click(win,92,285);click(win,1135,748)
        drag(1260,180,1260,775);click(win,1130,327);click(win,320,657)
        win.capture(out/"拖前.png")
        drag(1138,552,1094,516);click(win,941,29);win.capture(out/"拖后.png")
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
