"""仅向指定 Unity Player 窗口发送测试鼠标消息，不移动系统指针。"""
import sys,time
from pathlib import Path
import win32api,win32con,win32gui
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'DialogueScript'))
from player_window import PlayerWindow
w=PlayerWindow(int(sys.argv[1]));cmds=iter(sys.argv[2:])
for op in cmds:
    if op=='show':w.show_back()
    elif op=='click':w.click(int(next(cmds)),int(next(cmds)))
    elif op=='key':
        vk=int(next(cmds));win32gui.PostMessage(w.window,win32con.WM_KEYDOWN,vk,1);time.sleep(.05);win32gui.PostMessage(w.window,win32con.WM_KEYUP,vk,1)
    elif op=='snap':w.capture(Path(next(cmds)).resolve())
    elif op=='drag':
        x,y,tx,ty=[int(next(cmds)) for _ in range(4)];to=lambda a,b:win32api.MAKELONG(round(a),round(b))
        win32gui.PostMessage(w.window,win32con.WM_MOUSEMOVE,0,to(x,y))
        win32gui.PostMessage(w.window,win32con.WM_LBUTTONDOWN,win32con.MK_LBUTTON,to(x,y));time.sleep(.10)
        for i in range(1,9):
            win32gui.PostMessage(w.window,win32con.WM_MOUSEMOVE,win32con.MK_LBUTTON,to(x+(tx-x)*i/8,y+(ty-y)*i/8));time.sleep(.075)
        win32gui.PostMessage(w.window,win32con.WM_LBUTTONUP,0,to(tx,ty))
    elif op=='wait':time.sleep(float(next(cmds)))
    time.sleep(.18)
