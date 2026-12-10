"""Drive only our Unity test window on a named, noninteractive Win32 desktop.

Run "serve" for the Player and "send" for a list of normal mouse actions.
Each successful request is recorded in actions.jsonl for reproducibility.
"""
import argparse
import ctypes
import json
import os
from pathlib import Path
import subprocess
import time
import uuid

from PIL import Image
import pywintypes
import win32api, win32con, win32event, win32gui, win32process, win32service, win32ui


def send(out, actions):
    req = {"id": uuid.uuid4().hex, "actions": actions}
    pending = out / "command.tmp"
    pending.write_text(json.dumps(req), encoding="utf-8")
    pending.replace(out/"command.json")
    deadline = time.monotonic()+120
    while time.monotonic()<deadline:
        if (out/"ack.json").is_file():
            try:
                result = json.loads((out/"ack.json").read_text("utf8"))
            except (FileNotFoundError,PermissionError):
                time.sleep(.05)
                continue
            if result["id"]==req["id"]:
                if "error" in result: raise RuntimeError(result["error"])
                return
        time.sleep(.1)
    raise TimeoutError("Private test window did not acknowledge input")


def serve(app, out, workspace):
    ctypes.windll.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
    name="DirectorMotion-"+uuid.uuid4().hex[:12]
    desk=win32service.CreateDesktop(name,0,win32con.MAXIMUM_ALLOWED,pywintypes.SECURITY_ATTRIBUTES())
    si=win32process.STARTUPINFO();si.lpDesktop="winsta0\\"+name
    out.mkdir(parents=True,exist_ok=True)
    workspace.mkdir(parents=True,exist_ok=True)
    args=[str(app),"-force-d3d11","-screen-fullscreen","0","-screen-width","1360","-screen-height","820",
          "-director-workspace",str(workspace),"-logFile",str(out/"Player.log")]
    proc,thread,pid,_=win32process.CreateProcess(str(app),subprocess.list2cmdline(args),None,None,False,0,None,str(app.parent),si)
    thread.Close()
    matches=[]
    def find(window,_):
        if win32process.GetWindowThreadProcessId(window)[1]==pid and win32gui.GetClassName(window)=="UnityWndClass":
            matches.append(window)
        return True
    h=None
    try:
        deadline=time.monotonic()+90
        while time.monotonic()<deadline and not h:
            matches.clear()
            try: win32gui.EnumDesktopWindows(desk,find,None)
            except pywintypes.error: pass
            if matches and win32gui.GetClientRect(matches[0])[2]==1360: h=matches[0]
            else: time.sleep(.2)
        if not h: raise TimeoutError("No private 1360x820 Unity game window")
        def move(x,y,keys=0):
            win32gui.PostMessage(h,win32con.WM_MOUSEMOVE,keys,win32api.MAKELONG(x,y))
        def button(x,y,down):
            win32gui.PostMessage(h,win32con.WM_LBUTTONDOWN if down else win32con.WM_LBUTTONUP,
                                 win32con.MK_LBUTTON if down else 0,win32api.MAKELONG(x,y))
        def snap(filename):
            width,height=win32gui.GetClientRect(h)[2:]
            dest=win32gui.GetWindowDC(h);dc=win32ui.CreateDCFromHandle(dest);mem=dc.CreateCompatibleDC()
            bmp=win32ui.CreateBitmap();bmp.CreateCompatibleBitmap(dc,width,height);mem.SelectObject(bmp)
            try:
                if not ctypes.windll.user32.PrintWindow(h,mem.GetSafeHdc(),3):
                    raise RuntimeError("The private Unity window did not supply its pixels")
                im=Image.frombytes("RGB",(width,height),bmp.GetBitmapBits(True),"raw","BGRX")
                im.save(out/filename)
            finally:
                win32gui.DeleteObject(bmp.GetHandle());mem.DeleteDC();dc.DeleteDC();win32gui.ReleaseDC(h,dest)
        def perform(a):
            op,*v=a
            if op=="choose":
                image_file=Path(v[0]).resolve(strict=True)
                dialogs=[]
                def find_dialog(window,_):
                    if (win32process.GetWindowThreadProcessId(window)[1]==pid and win32gui.IsWindowVisible(window)
                            and win32gui.GetClassName(window)=="#32770"):
                        dialogs.append(window)
                    return True
                deadline=time.monotonic()+10
                while time.monotonic()<deadline and not dialogs:
                    win32gui.EnumDesktopWindows(desk,find_dialog,None)
                    if not dialogs:time.sleep(.2)
                if len(dialogs)!=1:raise RuntimeError("Expected the Player's open-file dialog")
                fields=[]
                def find_edit(window,_):
                    if win32gui.GetClassName(window)=="Edit" and win32gui.GetDlgCtrlID(window)==1148:
                        fields.append(window)
                    return True
                win32gui.EnumChildWindows(dialogs[0],find_edit,None)
                if len(fields)!=1:raise RuntimeError("File name field unavailable")
                win32gui.SendMessage(fields[0],win32con.WM_SETTEXT,0,str(image_file))
                win32gui.PostMessage(win32gui.GetDlgItem(dialogs[0],1),win32con.BM_CLICK,0,0)
                time.sleep(.4)
            elif op=="click":
                move(*v);time.sleep(.07);button(*v,True);time.sleep(.12);button(*v,False);time.sleep(.22)
            elif op in ("drag","orbit"):
                x,y,xx,yy=v;move(x,y);time.sleep(.08)
                down,up,mask=(win32con.WM_RBUTTONDOWN,win32con.WM_RBUTTONUP,win32con.MK_RBUTTON) if op=="orbit" else (
                    win32con.WM_LBUTTONDOWN,win32con.WM_LBUTTONUP,win32con.MK_LBUTTON)
                win32gui.PostMessage(h,down,mask,win32api.MAKELONG(x,y));time.sleep(.1)
                for i in range(1,9):move(round(x+(xx-x)*i/8),round(y+(yy-y)*i/8),mask);time.sleep(.04)
                win32gui.PostMessage(h,up,0,win32api.MAKELONG(xx,yy));time.sleep(.2)
            elif op=="wheel":
                x,y,delta=v;move(x,y);time.sleep(.08);px,py=win32gui.ClientToScreen(h,(x,y))
                win32gui.PostMessage(h,win32con.WM_MOUSEWHEEL,win32api.MAKELONG(0,delta&65535),win32api.MAKELONG(px&65535,py&65535));time.sleep(.35)
            elif op=="text":
                # A focused Unity IMGUI text field accepts ordinary editing keys and WM_CHAR.
                def key(code):
                    win32gui.PostMessage(h,win32con.WM_KEYDOWN,code,1);time.sleep(.035)
                    win32gui.PostMessage(h,win32con.WM_KEYUP,code,0xc0000001);time.sleep(.035)
                key(win32con.VK_END)
                for _ in range(18):key(win32con.VK_BACK)
                for character in v[0]:
                    win32gui.PostMessage(h,win32con.WM_CHAR,ord(character),1);time.sleep(.055)
            elif op=="wait": time.sleep(v[0])
            elif op=="snap":snap(v[0])
            elif op=="close":win32gui.PostMessage(h,win32con.WM_CLOSE,0,0)
            else:raise ValueError(op)
        (out/"ready.json").write_text(json.dumps({"pid":pid,"desktop":name,"window":h,"size":[1360,820]}),encoding="utf8")
        while win32event.WaitForSingleObject(proc,0)==win32con.WAIT_TIMEOUT:
            file=out/"command.json"
            if not file.exists():time.sleep(.15);continue
            # Windows can briefly retain the rename handle after the sender publishes the file.
            try:
                req=json.loads(file.read_text("utf8"))
                file.unlink()
            except (FileNotFoundError, PermissionError):
                time.sleep(.05)
                continue
            result={"id":req["id"]}
            try:
                for a in req["actions"]:perform(a)
                with (out/"actions.jsonl").open("a",encoding="utf8") as f:f.write(json.dumps(req["actions"],ensure_ascii=False)+"\n")
            except Exception as e:result["error"]=str(e)
            temp=out/"ack.tmp";temp.write_text(json.dumps(result),encoding="utf8");temp.replace(out/"ack.json")
    finally:
        if h and win32event.WaitForSingleObject(proc,0)==win32con.WAIT_TIMEOUT:
            win32gui.PostMessage(h,win32con.WM_CLOSE,0,0)
            win32event.WaitForSingleObject(proc,15000)
        proc.Close();desk.CloseDesktop()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="mode",required=True)
    run=sub.add_parser("serve");run.add_argument("player",type=Path);run.add_argument("output",type=Path);run.add_argument("workspace",type=Path)
    act=sub.add_parser("send");act.add_argument("output",type=Path);act.add_argument("actions",help="JSON array or @file")
    opt=parser.parse_args()
    if opt.mode=="serve":serve(opt.player.resolve(),opt.output.resolve(),opt.workspace.resolve())
    else:send(opt.output.resolve(),json.loads(Path(opt.actions[1:]).read_text("utf-8-sig") if opt.actions.startswith("@") else opt.actions))
