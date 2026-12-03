"""Scope UI verification to a single Player HWND. Never activate the window or use system-wide input."""
import ctypes
import sys
import time
from pathlib import Path

import win32api
import win32con
import win32gui
import win32process
import win32ui
from PIL import Image

ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))


class PlayerWindow:
    def __init__(self, pid):
        handles = []

        def add(window, _):
            if win32gui.GetClassName(window) == "UnityWndClass" and win32process.GetWindowThreadProcessId(window)[1] == int(pid):
                handles.append(window)

        win32gui.EnumWindows(add, None)
        if len(handles) != 1:
            raise RuntimeError(f"Expected one Unity window for PID {pid}, found {len(handles)}")
        self.window = handles[0]

    def show_back(self):
        win32gui.SetWindowPos(self.window, win32con.HWND_BOTTOM, 0, 0, 0, 0,
                              win32con.SWP_SHOWWINDOW | win32con.SWP_NOACTIVATE | win32con.SWP_NOMOVE | win32con.SWP_NOSIZE)

    def click(self, x, y):
        pos = win32api.MAKELONG(x, y)
        win32gui.PostMessage(self.window, win32con.WM_MOUSEMOVE, 0, pos)
        win32gui.PostMessage(self.window, win32con.WM_LBUTTONDOWN, win32con.MK_LBUTTON, pos)
        time.sleep(.09)
        win32gui.PostMessage(self.window, win32con.WM_LBUTTONUP, 0, pos)

    def capture(self, path):
        _, _, w, h = win32gui.GetClientRect(self.window)
        dc = win32gui.GetDC(self.window)
        wrapper = win32ui.CreateDCFromHandle(dc)
        context = wrapper.CreateCompatibleDC()
        image = win32ui.CreateBitmap()
        image.CreateCompatibleBitmap(wrapper, w, h)
        old = context.SelectObject(image)
        try:
            if not ctypes.windll.user32.PrintWindow(self.window, context.GetSafeHdc(), 3):
                raise RuntimeError("PrintWindow failed")
            pixels = Image.frombytes("RGB", (w, h), image.GetBitmapBits(True), "raw", "BGRX", 0, 1)
            pixels.save(path)
        finally:
            context.SelectObject(old)
            win32gui.DeleteObject(image.GetHandle())
            context.DeleteDC()
            win32gui.ReleaseDC(self.window, dc)


if __name__ == "__main__":
    win = PlayerWindow(sys.argv[1])
    action = sys.argv[2]
    if action == "show":
        win.show_back()
    elif action == "click":
        win.click(int(sys.argv[3]), int(sys.argv[4]))
    elif action == "capture":
        win.capture(Path(sys.argv[3]).resolve())
