"""向被测 Player 拥有的 Windows 文件窗口填写并提交实际文件名。"""
import ctypes,sys,time
from pathlib import Path
import win32api,win32gui,win32process,win32con

pid=int(sys.argv[1]);path=str(Path(sys.argv[2]).resolve())
ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
deadline=time.monotonic()+12
dialogs=[]
while time.monotonic()<deadline and not dialogs:
    def scan(handle,_):
        if win32gui.GetClassName(handle)!='#32770' or not win32gui.IsWindowVisible(handle):return
        owner=win32gui.GetWindow(handle,win32con.GW_OWNER)
        if owner and win32process.GetWindowThreadProcessId(owner)[1]==pid:dialogs.append(handle)
    win32gui.EnumWindows(scan,None)
    if not dialogs:time.sleep(.1)
if not dialogs:raise RuntimeError('未找到属于测试 Player 的文件窗口。')
dialog=dialogs[0]
win32api.keybd_event(0x12,0,0,0);win32api.keybd_event(0x12,0,2,0);win32gui.SetForegroundWindow(dialog);time.sleep(.12)
fields=[]
def field(child,_):
    if win32gui.IsWindowVisible(child) and win32gui.GetClassName(child)=='Edit' and win32gui.GetDlgCtrlID(child) in (1001,1148):fields.append(child)
win32gui.EnumChildWindows(dialog,field,None)
edit=fields[0]
def click(control):
    l,t,r,b=win32gui.GetWindowRect(control);point=((l+r)//2,(t+b)//2)
    if win32gui.GetAncestor(win32gui.WindowFromPoint(point),win32con.GA_ROOT)!=dialog:raise RuntimeError('测试窗口受遮挡。')
    win32api.SetCursorPos(point);win32api.mouse_event(2,0,0);time.sleep(.05);win32api.mouse_event(4,0,0)
click(edit)
win32gui.SendMessage(edit,win32con.EM_SETSEL,0,-1)
replace=ctypes.windll.user32.SendMessageW
replace.argtypes=[ctypes.c_void_p,ctypes.c_uint,ctypes.c_size_t,ctypes.c_void_p]
replace(edit,win32con.EM_REPLACESEL,1,ctypes.cast(ctypes.c_wchar_p(path),ctypes.c_void_p))
actual=ctypes.create_unicode_buffer(2048)
replace(edit,win32con.WM_GETTEXT,len(actual),ctypes.cast(actual,ctypes.c_void_p))
if actual.value!=path:raise RuntimeError(('文件名输入失败。',actual.value,path))
time.sleep(.2)
click(win32gui.GetDlgItem(dialog,1))
time.sleep(.5)
