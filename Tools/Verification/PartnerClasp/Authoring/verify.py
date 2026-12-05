"""在 1280×800 的正式工作台编辑掌面接触，以磁盘上的工程核对撤销、重做和重开。"""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import time
import uuid

import numpy as np
from PIL import Image
import win32api
import win32con
import win32gui

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "PartnerGripRetake"))
from check_window import click, close, root, start
from author import number


def load(file):
    return json.loads(file.read_text("utf-8-sig"))


def verify_saved(doc, grip, target, load_value, delay):
    end = time.monotonic() + 45
    while time.monotonic() < end:
        try:
            project = load(doc)
            cue = project["contacts"][0]
            values = [cue["partnerGrip"], cue["targetGrip"], cue["partnerLoad"], cue["loadDelay"]]
            if np.allclose(values, [grip, target, load_value, delay], atol=1e-6) and cue["hold"] == 51 and cue["fadeOut"] == 10:
                return project
        except (OSError, ValueError, KeyError):
            # 保存附件时，Windows 会短暂独占工程文件。
            pass
        time.sleep(.25)
    raise AssertionError(f"未读到已应用的握持、发力及松手设置：{doc}")


def apply_y(win, screenshot):
    # 属性底部的实测提示会随两手距离改变高度。直接从工作台画出的「应用接触设置」按钮定位。
    for _ in range(24):
        win.capture(screenshot)
        with Image.open(screenshot) as im:
            pixels = np.asarray(im.convert("RGB")).astype(int)
        match = (np.max(abs(pixels[:, 1021] - [180, 221, 192]), axis=1) < 6)
        rows = np.flatnonzero(match & (np.arange(len(match)) > 330))
        spans = np.split(rows, np.flatnonzero(np.diff(rows) > 1) + 1)
        for span in spans:
            if len(span) >= 25:
                return int((span[0] + span[-1]) // 2)
        time.sleep(.4)
    raise AssertionError("未看到「应用接触设置」按钮")


def select_contact(win):
    click(win, 95, 398)
    click(win, 1221, 165)
    click(win, 1115, 315)
    time.sleep(.6)


def seek35(win, screenshot):
    for _ in range(10):
        click(win, 595, 657)
        time.sleep(.5)
        win.capture(screenshot)
        with Image.open(screenshot) as im:
            if im.convert("RGB").getpixel((591, 650)) == (229, 187, 126):
                return
    raise AssertionError("时间尺未到第 35 帧")


def drag_load_marker(win):
    # 抓第 22 帧的发力线，移到第 35 帧。第 13 帧的接触开始位置应保持。
    def pointer(event, x, flags=0):
        pos = win32api.MAKELONG(x, 786)
        win32gui.PostMessage(win.window, event, flags, pos)
        time.sleep(.25)

    pointer(win32con.WM_MOUSEMOVE, 480)
    pointer(win32con.WM_LBUTTONDOWN, 480, win32con.MK_LBUTTON)
    for x in (503, 535, 560, 591):
        pointer(win32con.WM_MOUSEMOVE, x, win32con.MK_LBUTTON)
    pointer(win32con.WM_LBUTTONUP, 591)


def run(player, baseline, out):
    out.mkdir(parents=True, exist_ok=True)
    doc = out / "牵引-主动与回应.director"
    shutil.copyfile(baseline, doc)
    original = load(doc)
    old = original["contacts"][0]
    assert old["start"] == 13 and old["hold"] == 61 and old["fadeOut"] == 0
    motions = out / "Motions"
    motions.mkdir(exist_ok=True)
    for motion in original["importedMotions"]:
        bvh = motion["asset"][4:] + ".bvh"
        shutil.copyfile(baseline.parent / "Motions" / bvh, motions / bvh)
    history = {}
    screen = out / "定位属性.png"

    with tempfile.TemporaryDirectory(prefix="DirectorClaspGUI-") as folder:
        install = Path(folder) / "Player"
        shutil.copytree(player.parent, install)
        # 隔离自动草稿。播放器、程序集及随包素材均来自传入的正式构建。
        data = install / "DirectorStudio_Data"
        company = ("Director QA" + uuid.uuid4().hex[:4]).encode()
        config = data / "globalgamemanagers"
        raw = config.read_bytes()
        assert raw.count(b"Director Studio") == 1 and len(company) == len(b"Director Studio")
        config.write_bytes(raw.replace(b"Director Studio", company))
        (data / "app.info").write_text(company.decode() + "\n导演片场\n", "utf8")

        exe = install / player.name
        app, win = start(exe, doc, out / "编辑.log")
        try:
            select_contact(win)
            click(win, 1193, 578)  # 双手握住
            click(win, 1130, 614)  # 拉近
            click(win, 1131, 648)  # 分别调握力与发力帧
            number(win, 1042, 702, .85)
            number(win, 1164, 702, .75)
            number(win, 1072, 755, .45)
            click(win, 1260, 778)
            time.sleep(.5)
            y = apply_y(win, screen)
            number(win, 1080, y - 238, 9)
            number(win, 1127, y - 37, 51)
            number(win, 1201, y - 37, 10)
            click(win, 1129, y)

            def save(label, load_value=.45, delay=9):
                click(win, 939, 28)
                project = verify_saved(doc, .85, .75, load_value, delay)
                assert project["shots"] == original["shots"]
                assert project["importedMotions"] == original["importedMotions"]
                assert [a["path"] for a in project["actors"]] == [a["path"] for a in original["actors"]]
                assert [a["id"] for a in project["actors"]] == [a["id"] for a in original["actors"]]
                history[label] = project["contacts"][0]

            save("拉近")
            # 详情展开后，短窗口会把三种推拉按钮卷出上边缘。
            click(win, 1260, 115)
            click(win, 1260, 115)
            time.sleep(.6)
            click(win, 1211, 613)
            save("推开", -.45)
            click(win, 667, 28)
            save("撤销推开")
            click(win, 730, 28)
            save("重做推开", -.45)
            click(win, 667, 28)
            save("恢复拉近")
            seek35(win, screen)
            click(win, 1260, 778)
            click(win, 1260, 778)
            y = apply_y(win, screen)
            click(win, 1125, y - 203)
            save("从第35帧发力", delay=22)
            click(win, 667, 28)
            save("恢复第22帧发力")
            drag_load_marker(win)
            save("时间线拖发力点", delay=22)
            assert history["时间线拖发力点"]["start"] == 13
            click(win, 667, 28)
            save("一次撤销发力点拖动")
        finally:
            close(app, win)

        app, win = start(exe, doc, out / "重新打开.log")
        try:
            select_contact(win)
            click(win, 1131, 648)
            click(win, 1260, 778)
            seek35(win, screen)
            win.capture(out / "重新打开的握持与发力.png")
            click(win, 939, 28)
            assert verify_saved(doc, .85, .75, .45, 9)["contacts"][0] == history["拉近"]
        finally:
            close(app, win)
    assembly = player.parent / "DirectorStudio_Data/Managed/Assembly-CSharp.dll"
    record = dict(assemblySha256=hashlib.sha256(assembly.read_bytes()).hexdigest(), history=history,
                  reopened=True, routeKeyCounts=[len(actor["path"]) for actor in original["actors"]])
    (out / "工作台握持与发力.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), "utf8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("out", type=Path)
    cli.add_argument("--player", type=Path, default=root / "Build/Windows/DirectorStudio.exe")
    cli.add_argument("--baseline", type=Path, default=root / "Assets/StreamingAssets/Examples/MotionPartnerContact.director")
    args = cli.parse_args()
    run(args.player.resolve(), args.baseline.resolve(), args.out.resolve())
