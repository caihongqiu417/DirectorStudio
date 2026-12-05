"""通过普通 1280×800 客户端的点击，修改反馈并验证保存、复开和恢复。"""
import copy
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "Tools/Verification/DialogueScript"))
from verify_player import click, close, read, start


def select_block(win):
    click(win, 93, 288)
    click(win, 558, 660)  # 格挡后的第一帧。
    click(win, 1260, 738)  # 属性面板向下翻页到接触反馈。


def moving_shot(source):
    doc = read(source)
    first = doc["shots"][0]["keys"][0]
    last = copy.deepcopy(first)
    first["frame"] = 0
    last["frame"] = 60
    last["position"]["x"] += .8
    last["position"]["z"] += .35
    doc["shots"][0]["keys"] = [first, last]
    return doc


def main():
    exe, original, out = [Path(arg).resolve() for arg in sys.argv[1:4]]
    out.mkdir(parents=True, exist_ok=True)
    project = out / "运镜格挡.director"
    doc = moving_shot(original)
    project.write_text(json.dumps(doc, ensure_ascii=False), "utf8")
    run, win = start(exe, project, out / "编辑.log")
    try:
        select_block(win)
        win.capture(out / "开启.png")
        click(win, 1125, 593)
        click(win, 940, 29)
        win.capture(out / "关闭.png")
        written = read(project)["combatCues"][0]["effects"]
        expected = dict(doc["combatCues"][0]["effects"], impact=False)
        assert written == expected, written
    finally:
        close(run, win)

    run, win = start(exe, project, out / "复开.log")
    try:
        select_block(win)
        win.capture(out / "复开.png")
        click(win, 1125, 593)
        click(win, 940, 29)
        win.capture(out / "恢复.png")
        assert read(project)["combatCues"][0]["effects"] == dict(expected, impact=True)
    finally:
        close(run, win)

    def viewport(name):
        with Image.open(out / (name + ".png")) as image:
            return np.array(image.convert("RGB").crop((235, 120, 994, 536)), dtype=np.int16)
    def changed(a,b):
        return int((np.abs(viewport(a)-viewport(b)).max(axis=2)>12).sum())

    rows = {a+"-"+b:changed(a,b) for a,b in [("开启","关闭"),("关闭","复开"),("复开","恢复"),("开启","恢复")]}
    meta = dict(settings=written,viewportPixels=rows,button="双人战斗 · 技能 → 接触反馈",ui="1280×800")
    (out / "交互实测.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), "utf8")
    print(meta)
    assert rows["开启-关闭"] > 100 and rows["复开-恢复"] > 100
    assert rows["关闭-复开"] < 15 and rows["开启-恢复"] < 15


if __name__ == "__main__":
    main()
