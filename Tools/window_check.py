"""运行中的发行版窗口验收。以进程号选择被测窗口，使用客户区像素坐标。"""
import sys, ctypes, time
from pathlib import Path
import win32api, win32gui, win32process, win32con, win32ui
from PIL import Image, ImageGrab
ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
pid=int(sys.argv[1]); matches=[]
def candidate(hwnd, unused):
    if win32process.GetWindowThreadProcessId(hwnd)[1]==pid and win32gui.IsWindowVisible(hwnd):
        matches.append(hwnd)
win32gui.EnumWindows(candidate,None)
if not matches: raise RuntimeError('No visible window')
hwnd=next((w for w in matches if win32gui.GetClassName(w)=='UnityWndClass'),matches[0])
def focus():
    shell=ctypes.windll.user32
    shell.keybd_event(0x12,0,0,0);shell.keybd_event(0x12,0,2,0)
    win32gui.SetForegroundWindow(hwnd)
    time.sleep(.12)
    if win32gui.GetForegroundWindow()!=hwnd:raise RuntimeError('Target did not acquire focus')
def snap(name):
    focus()
    x,y=win32gui.ClientToScreen(hwnd,(0,0));_,_,w,h=win32gui.GetClientRect(hwnd)
    im=ImageGrab.grab((x,y,x+w,y+h),all_screens=True)
    path=Path(__file__).resolve().parent.parent/'Evidence'/name
    im.save(path)
    print('saved',name,w,h)
def click(x,y):
    focus()
    point=win32gui.ClientToScreen(hwnd,(x,y))
    if win32gui.GetAncestor(win32gui.WindowFromPoint(point),win32con.GA_ROOT)!=hwnd:
        raise RuntimeError('Another window covers that point')
    win32api.SetCursorPos(point)
    win32api.mouse_event(win32con.MOUSEEVENTF_LEFTDOWN,0,0,0,0)
    time.sleep(.08)
    win32api.mouse_event(win32con.MOUSEEVENTF_LEFTUP,0,0,0,0)
    time.sleep(.14)
def enter(value):
    focus()
    class Key(ctypes.Structure):
        _fields_=[('code',ctypes.c_ushort),('scan',ctypes.c_ushort),('flags',ctypes.c_uint),('time',ctypes.c_uint),('info',ctypes.c_size_t)]
    class Data(ctypes.Union):
        _fields_=[('key',Key),('mouse',ctypes.c_byte*(32 if ctypes.sizeof(ctypes.c_void_p)==8 else 24))]
    class Input(ctypes.Structure):
        _fields_=[('type',ctypes.c_uint),('data',Data)]
    win32api.keybd_event(win32con.VK_CONTROL,0,0,0);win32api.keybd_event(ord('A'),0,0,0)
    win32api.keybd_event(ord('A'),0,win32con.KEYEVENTF_KEYUP,0);win32api.keybd_event(win32con.VK_CONTROL,0,win32con.KEYEVENTF_KEYUP,0)
    for unit in memoryview(value.encode('utf-16-le')).cast('H'):
        events=(Input*2)()
        for i,flags in enumerate((4,6)):
            events[i].type=1;events[i].data.key=Key(0,unit,flags,0,0)
        if ctypes.windll.user32.SendInput(2,events,ctypes.sizeof(Input))!=2:raise RuntimeError('输入未送到被测窗口。')
    time.sleep(.12)

def drag(x,y,to_x,to_y):
    focus()
    points=[win32gui.ClientToScreen(hwnd,(int(x+(to_x-x)*i/12),int(y+(to_y-y)*i/12))) for i in range(13)]
    if any(win32gui.GetAncestor(win32gui.WindowFromPoint(p),win32con.GA_ROOT)!=hwnd for p in points):
        raise RuntimeError('拖动路径超出测试工作台。')
    win32api.SetCursorPos(points[0]);win32api.mouse_event(win32con.MOUSEEVENTF_LEFTDOWN,0,0)
    try:
        for point in points[1:]:
            win32api.SetCursorPos(point);time.sleep(.035)
    finally:win32api.mouse_event(win32con.MOUSEEVENTF_LEFTUP,0,0)
    time.sleep(.2)

if __name__=='__main__':
    args=sys.argv[2:]
    while args:
        what=args.pop(0)
        if what=='snap':snap(args.pop(0))
        elif what=='click':click(int(args.pop(0)),int(args.pop(0)))
        elif what=='enter':enter(args.pop(0))
        elif what=='drag':drag(*(int(args.pop(0)) for _ in range(4)))
        elif what=='wait':time.sleep(float(args.pop(0)))
