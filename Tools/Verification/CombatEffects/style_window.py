"""在 1280×800 的 Windows 工作台编辑单个造型字段，核对保存和重新打开的属性。"""
import json,shutil,sys,time
from pathlib import Path
import win32con,win32gui
root=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import start,click,close,text_input,read

def open_panel(win):
    click(win,94,289)
    for _ in range(4):click(win,1260,763)
    click(win,1191,560)
    for _ in range(7):click(win,1260,763)

def main():
    exe,source=[Path(a).resolve() for a in sys.argv[1:3]]
    out=source.parent/"工作台造型复查";out.mkdir(exist_ok=True)
    project=source.with_name("手调造型.director");shutil.copyfile(source,project)
    original=read(project)["combatCues"][0]["effects"]
    run,win=start(exe,project,out/"修改.log")
    try:
        open_panel(win);win.capture(out/"01开启.png")
        click(win,1230,385);click(win,1214,455);click(win,1120,567)
        for k in [35]+[8]*8:
            win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,k,1);win32gui.PostMessage(win.window,win32con.WM_KEYUP,k,1);time.sleep(.035)
        text_input(win,["0.82"]);click(win,1125,763);click(win,942,29);win.capture(out/"02保存.png")
        written=read(project)["combatCues"][0]["effects"]
        assert written["style"]=="storm" and written["palette"]=="F0A33C" and abs(written["span"]-.82)<.0001,written
        for key in original:
            if key not in ("style","palette","span"):assert written[key]==original[key],key
    finally:close(run,win)
    run,win=start(exe,project,out/"重开.log")
    try:
        open_panel(win);win.capture(out/"03重开.png")
        assert read(project)["combatCues"][0]["effects"]==written
        (out/"工作台保存.json").write_text(json.dumps(written,ensure_ascii=False,indent=2),"utf8")
    finally:close(run,win)

if __name__=="__main__":main()
