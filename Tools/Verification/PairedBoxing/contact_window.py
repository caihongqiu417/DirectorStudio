"""从正常的 1280×800 工作台给已有双人动捕补交锋，保存、撤销、重做及加入镜头。"""
import argparse
import json
from pathlib import Path
import shutil
import sys
import time

import win32con
import win32gui

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"DialogueScript"))
from verify_player import click, close, start, text_input


def saved(win, source, ready):
    until=time.monotonic()+100
    while time.monotonic()<until:
        click(win,941,28)
        try:
            doc=json.loads(source.read_text("utf-8-sig"))
            if ready(doc):return doc
        except (PermissionError,json.JSONDecodeError):
            pass
        time.sleep(.5)
    raise RuntimeError("工作台未保存预期操作")


def author(exe,folder):
    baseline=json.loads((folder/"baseline.director").read_text("utf-8-sig"))
    source=folder/"实机编排.director"
    shutil.copyfile(folder/"baseline.director",source)
    run,win=start(exe,source,folder/"工作台.log")
    try:
        click(win,85,289); time.sleep(1);win.capture(folder/"01-排入前.png")
        click(win,1132,327)  # 月弧，见战斗样式一行。
        click(win,1132,402)
        doc=saved(win,source,lambda d:len(d["combatCues"])==1)
        cue=doc["combatCues"][0]
        assert cue["useActorPerformance"] and not cue["sourceClip"] and not cue["reactionClip"]
        assert doc["actors"]==baseline["actors"] and doc["importedMotions"]==baseline["importedMotions"]
        shutil.copyfile(source,folder/"保留原动作.director")
        win.capture(folder/"02-交锋已排入.png")
        click(win,666,29)
        undone=saved(win,source,lambda d:not d["combatCues"])
        assert undone["actors"]==baseline["actors"]
        click(win,731,29)
        redone=saved(win,source,lambda d:len(d["combatCues"])==1)
        assert redone["combatCues"]==doc["combatCues"] and redone["actors"]==doc["actors"]
        click(win,1132,597)
        with_camera=saved(win,source,lambda d:d["shots"]!=baseline["shots"])
        assert with_camera["actors"]==baseline["actors"] and with_camera["combatCues"]==doc["combatCues"]
        shutil.copyfile(source,folder/"保留原动作-横移镜.director")
        win.capture(folder/"03-横移镜头.png")
    finally:
        close(run,win)


def move_route(exe,folder):
    source=folder/"窗口调整走位.director"
    shutil.copyfile(folder/"保留原动作.director",source)
    original=json.loads(source.read_text("utf-8-sig"))
    actor=original["actors"][1]
    run,win=start(exe,source,folder/"移动对手.log")
    try:
        def field(x,value):
            click(win,x,427)
            for key in [win32con.VK_HOME]+[win32con.VK_DELETE]*8:
                win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,key,1)
                win32gui.PostMessage(win.window,win32con.WM_KEYUP,key,1)
            text_input(win,[str(value)])
        click(win,100,433);click(win,1037,164);click(win,1130,278)
        for name,dx,dz in [("靠近",-.22,-.50),("远离",2,0)]:
            field(1051,dx);field(1208,dz);click(win,1131,465)
            doc=saved(win,source,lambda d:abs(d["actors"][1]["position"]["x"]-actor["position"]["x"]-dx)<1e-5)
            moved=doc["actors"][1]
            for a,b in zip([actor]+actor["path"],[moved]+moved["path"]):
                for axis,delta in zip("xyz",[dx,0,dz]):
                    assert abs(b["position"][axis]-a["position"][axis]-delta)<1e-5
            assert moved["actions"]==actor["actions"] and doc["combatCues"]==original["combatCues"]
            shutil.copyfile(source,folder/(name+"-工作台走位.director"))
            win.capture(folder/(name+"-工作台走位.png"))
            click(win,666,29)
            saved(win,source,lambda d:d["actors"]==original["actors"])
    finally:
        close(run,win)


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("exe",type=Path);p.add_argument("folder",type=Path)
    p.add_argument("--move",action="store_true")
    args=p.parse_args()
    (move_route if args.move else author)(args.exe.resolve(),args.folder.resolve())
