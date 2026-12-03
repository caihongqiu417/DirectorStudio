"""Run on the known 1280x800 Windows workbench: python verify_player.py PROGRAM.exe EMPTY_EVIDENCE_DIR."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import win32con
import win32gui
import win32process
from PIL import Image, ImageChops
from player_window import PlayerWindow


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def read(file):
    return json.loads(file.read_text("utf-8-sig"))


def text_input(win, lines):
    for i, line in enumerate(lines):
        if i:
            win32gui.PostMessage(win.window, win32con.WM_KEYDOWN, 13, 1)
            win32gui.PostMessage(win.window, win32con.WM_KEYUP, 13, 1)
            time.sleep(.1)
        for char in line:
            win32gui.PostMessage(win.window, win32con.WM_CHAR, ord(char), 1)
            time.sleep(.05)


def click(win, x, y):
    win.click(x, y)
    time.sleep(.22)


def start(exe, source, log):
    info = subprocess.STARTUPINFO()
    info.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow = win32con.SW_HIDE
    run = subprocess.Popen([str(exe), "-force-d3d11", "-screen-fullscreen", "0", "-screen-width", "1280",
                            "-screen-height", "800", "-logFile", str(log), str(source)], startupinfo=info)
    for _ in range(180):
        try:
            win = PlayerWindow(run.pid)
            win.show_back()
            # Unity 会先创建窗口、再加载场景。等工作台的导出按钮真正绘出才点击。
            frame=source.parent / "ready.png"
            win.capture(frame)
            with Image.open(frame) as screen:
                red,green,blue=screen.convert("RGB").getpixel((1254,15))
            if red>120 and green>155 and green>red+10 and blue>120:
                time.sleep(.35)
                return run, win
            time.sleep(.15)
        except RuntimeError:
            if run.poll() is not None:
                raise RuntimeError("Player 已提前结束")
            time.sleep(.15)
    raise TimeoutError("未找到测试窗口")


def close(run, win):
    win32gui.PostMessage(win.window, win32con.WM_CLOSE, 0, 0)
    run.wait(timeout=35)


def main():
    original = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise ValueError("使用新的证据目录")
    temp = Path(tempfile.mkdtemp(prefix="DirectorScriptUI-"))
    copied = temp / "Player"
    shutil.copytree(original.parent, copied)
    exe = copied / original.name
    data = copied / "DirectorStudio_Data"
    # 只改验收副本的缓存公司名。同长度字串避免移动 Unity 序列化的后续字段。
    config = data / "globalgamemanagers"
    raw = config.read_bytes()
    company, private = b"Director Studio", b"Director QA0606"
    assert raw.count(company) == 1 and len(company) == len(private)
    config.write_bytes(raw.replace(company, private))
    (data / "app.info").write_text(private.decode() + "\n导演片场\n", "utf-8")
    assembly = Path("DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    assert digest(exe) == digest(original) and digest(copied / assembly) == digest(original.parent / assembly)
    source = temp / "source.director"
    source.write_text(json.dumps(dict(version=1, title="等船 · 双人对白本", fps=24, duration=48, actors=[], shots=[],
                                      props=[], dialogue=[], stage=dict(set="Studio", weather="Clear", intensity=1, hour=12)), ensure_ascii=False), "utf-8")
    expected = ["船还会来吗？", "灯还亮着。", "那就再等一会儿。"]
    run, win = start(exe, source, temp / "write.log")
    try:
        click(win, 100, 617)
        click(win, 890, 171)
        time.sleep(.6)
        click(win, 890, 171)
        time.sleep(.6)
        click(win, 300, 337)
        # 只点输入框一次。若首字之后控件焦点丢失，下一项断言会失败。
        text_input(win, [tag + "：" + text for tag, text in zip("甲乙甲", expected)])
        time.sleep(.3)
        win.capture(out / "三句字幕预排.png")
        click(win, 1020, 667)
        click(win, 940, 29)
        written = read(source)
        assert [s["text"] for s in written["dialogue"]] == expected
        win.capture(out / "写入对白时间线.png")
        click(win, 666, 29)
        click(win, 940, 29)
        undo = read(source)
        assert undo["dialogue"] == [] and len(undo["actors"]) == 2 and undo["duration"] == 48
        click(win, 731, 29)
        click(win, 940, 29)
        redo = read(source)
        assert redo["dialogue"] == written["dialogue"] and redo["duration"] == 90
    finally:
        close(run, win)
    run, win = start(exe, source, temp / "reopen.log")
    try:
        click(win, 90, 760)
        win.capture(out / "复开第二句.png")
        click(win, 756, 625)
        win.capture(temp / "caption-off.png")
        # 比较摄影画幅底部实际像素，只切换工作台的字幕开关。
        area = (360, 480, 885, 555)
        on = Image.open(out / "复开第二句.png").convert("RGB").crop(area)
        off = Image.open(temp / "caption-off.png").convert("RGB").crop(area)
        diff = ImageChops.difference(on, off)
        red, green, blue = diff.split()
        maximum = ImageChops.lighter(ImageChops.lighter(red, green), blue)
        changed = maximum.width * maximum.height - maximum.histogram()[0]
        assert changed > 60, f"字幕开关仅有 {changed} 个画面像素变化"
        click(win, 756, 625)
        click(win, 934, 83)
        win.capture(out / "全屏试读字幕.png")
    finally:
        close(run, win)
    shutil.copyfile(source, out / "等船 · 双人对白本.director")
    proof = {"resolution": [1280, 800], "source": str(original), "exeSha256": digest(original),
             "assemblySha256": digest(copied / assembly), "scope": "正式二进制的副本；单独隔离公司名称，保护制作草稿。",
             "foregroundPID": win32process.GetWindowThreadProcessId(win32gui.GetForegroundWindow())[1],
             "typedWithOneFocus": True, "cues": written["dialogue"], "undoActorCount": len(undo["actors"]),
             "undoDuration": undo["duration"], "undoCues": len(undo["dialogue"]), "redoSameCueIDs": True,
             "reopenedDuration": redo["duration"], "viewportCaptionChangedPixels": changed, "temp": str(temp)}
    (out / "正式客端对白本.json").write_text(json.dumps(proof, ensure_ascii=False, indent=2), "utf-8")
    print(json.dumps(proof, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
