"""在独立的 1280×800 工作台收藏演出，另开空工程换演员，核对整步撤销和重做。"""
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

import cv2
import numpy as np
from PIL import Image
import win32con
import win32gui
from win32com.shell import shell, shellcon


tool = Path(__file__).resolve().parent
root = tool.parents[2]
sys.path.insert(0, str(root / "Tools/Verification/DialogueScript"))
from verify_player import start, close, click, text_input


def run_window(exe, source, work, out, shelf_file):
    observation = work / "state.json"
    os.environ["DIRECTOR_SHELF_OBSERVE"] = str(observation)
    run, win = start(exe, source, out / "窗口.log")
    try:
        def project():
            time.sleep(.6)
            return json.loads(observation.read_text("utf-8-sig"))

        def shelf():
            return Path(str(observation) + ".shelf").read_text("utf-8-sig").split("\n")

        def scroll(y):
            subprocess.run([sys.executable, str(tool.parent / "Wrist/window.py"), str(run.pid),
                            "drag", "1260", str(y), "1260", "780"], check=True)

        def key(code):
            win32gui.PostMessage(win.window, win32con.WM_KEYDOWN, code, 1)
            time.sleep(.025)
            win32gui.PostMessage(win.window, win32con.WM_KEYUP, code, 1)

        # 在实际控件上查字，属性面板已有其他收藏时，新增行会推走滚动位置。
        sheet = Image.open(tool / "控件定位.png").convert("L")
        def row(index, width, height):
            snap = work / "panel.png"
            win.capture(snap)
            panel = np.array(Image.open(snap).convert("L"))[100:798, 1008:1260]
            label = np.array(sheet.crop((0, index*30, width, index*30 + height)))
            result = cv2.matchTemplate(panel, label, cv2.TM_CCOEFF_NORMED)
            _, certainty, _, (_, y) = cv2.minMaxLoc(result)
            assert certainty > .80, (index, certainty)
            return 100 + y + height // 2

        original = project()
        click(win, 92, 285)
        scroll(180)
        click(win, 1130, row(0, 124, 30))
        scroll(350)
        click(win, 1110, row(1, 75, 21) + 25)
        key(win32con.VK_END)
        for _ in range(12):
            key(win32con.VK_BACK)
        text_input(win, [shelf_file.stem])
        time.sleep(.35)
        assert shelf()[0] == shelf_file.stem
        click(win, 1120, row(2, 198, 30))
        time.sleep(1.6)
        assert shelf_file.is_file()

        click(win, 806, 29)   # 新建
        click(win, 548, 449)  # 新建空工程
        empty = project()
        assert not any(empty[key] for key in ("actors", "combatCues", "shots", "importedMotions"))
        for y in (476, 515):
            click(win, 93, 360)   # 添加演员
            click(win, 638, y)    # 骑士、法师
            time.sleep(.7)
        click(win, 92, 285)
        click(win, 405, 657)  # 时间线第 38 帧
        before = project()
        assert [a["asset"] for a in before["actors"]] == ["Knight", "Mage"]
        assert int(Path(str(observation) + ".frame").read_text("utf-8-sig")) == 38
        for _ in shelf_file.parent.glob("*.directorskill"):
            if Path(shelf()[1]) == shelf_file:
                break
            click(win, 1230, 536)
        assert Path(shelf()[1]) == shelf_file
        win.capture(out / "排入前.png")

        click(win, 1135, 576)  # 在当前帧排给这两名演员
        time.sleep(1.7)
        after = project()
        assert len(after["combatCues"]) == len(after["shots"]) == 1
        assert len(after["importedMotions"]) == 2
        cue = after["combatCues"][0]
        assert cue["start"] == after["shots"][0]["start"] == 38
        assert [cue["attacker"], cue["defender"]] == [a["id"] for a in before["actors"]]
        for field in ("sourceClip", "reactionClip"):
            assert cue[field] and cue[field] == original["combatCues"][0][field]
        win.capture(out / "排入后.png")
        click(win, 666, 29)   # 撤销
        assert project() == before
        click(win, 730, 29)   # 重做
        assert project() == after
        print("PASS 第 38 帧；演员、动作、接招和机位重绑；整份工程撤销、重做相等。")
    finally:
        close(run, win)


def main():
    out = root / "Evidence/CombatShelf"
    out.mkdir(parents=True, exist_ok=True)
    stamp = uuid.uuid4().hex[:8].upper()
    documents = Path(shell.SHGetFolderPath(0, shellcon.CSIDL_PERSONAL, None, 0))
    shelf_dir = documents / "导演片场/我的技能演出"
    shelf_file = shelf_dir / ("QA-" + stamp + ".directorskill")
    assert not shelf_file.exists()

    with tempfile.TemporaryDirectory(prefix="DirectorShelfQA-") as temporary:
        work = Path(temporary)
        helper = runpy.run_path(str(tool.parent / "PoseTiming/verify.py"))
        exe = helper["private_player"](root / "Build/Windows/DirectorStudio.exe", work,
                                       Path("D:/ProgramFiles/Unity6.2/Editor/Data"), tool / "CombatShelfProbe.cs")
        # 复制的 Player 用独立公司名，Unity 自动草稿和偏好写到本次测试目录。
        data = exe.parent / "DirectorStudio_Data"
        metadata = data / "globalgamemanagers"
        content = metadata.read_bytes()
        company = ("ShelfQA" + stamp).encode("ascii")
        old = b"Director Studio"
        assert len(old) == len(company) and content.count(old) == 1
        metadata.write_bytes(content.replace(old, company))
        (data / "app.info").write_text(company.decode() + "\n导演片场\n", "utf8")
        media = data / "StreamingAssets/Examples/Motions"
        media.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(root / "Assets/StreamingAssets/Examples/Motions/combat.json", media / "combat.json")
        source = work / "双人源工程.director"
        base = root / "Evidence/CombatLibrary/时机"
        shutil.copyfile(base / "时机回读.director", source)
        for name in ("Motions", "Models"):
            shutil.copytree(base / name, work / name)
        try:
            run_window(exe, source, work, out, shelf_file)
        finally:
            if shelf_file.is_file() and shelf_file.parent.resolve() == shelf_dir.resolve():
                shelf_file.unlink()


if __name__ == "__main__":
    main()
