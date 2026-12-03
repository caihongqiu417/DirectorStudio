"""Click the ordinary gallery entry in the standalone Windows QA player."""
import ctypes
import ctypes.wintypes as wt
from pathlib import Path
import sys
import time


pid = int(sys.argv[1])
signal = Path(sys.argv[2])
outdir = Path(sys.argv[3])
user = ctypes.windll.user32
found = []


@ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
def reveal(window, _):
    owner = wt.DWORD()
    user.GetWindowThreadProcessId(window, ctypes.byref(owner))
    name = ctypes.create_unicode_buffer(80)
    user.GetClassNameW(window, name, 80)
    if owner.value == pid and name.value == 'UnityWndClass':
        user.ShowWindow(window, 4)
        found.append(window)
    return True


for _ in range(150):
    user.EnumWindows(reveal, 0)
    if found:
        break
    time.sleep(.1)
if not found:
    raise RuntimeError('Windows Player did not open')

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'Tools'))
import window_check as player

for _ in range(200):
    if signal.exists() and signal.stat().st_size:
        break
    time.sleep(.1)
open_x, open_y, card_x, card_y = map(int, signal.read_text().split())
print('window clicks', open_x, open_y, card_x, card_y)
player.click(open_x, open_y)
time.sleep(.5)
player.snap(str(outdir / '剧情与表演示例库.png'))
player.click(card_x, card_y)
