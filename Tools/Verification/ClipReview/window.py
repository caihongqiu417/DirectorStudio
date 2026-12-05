"""用真实工作台的入点、出点、速度和逐帧控件完成一次动态审片。"""
import os
import json
from pathlib import Path
import sys
import tempfile
import time
from zipfile import ZipFile

from PIL import Image
import win32con
import win32gui

tool=Path(__file__).resolve().parent
root=tool.parents[2]
sys.path.insert(0,str(tool.parent/"SceneBoards"))
from verify import fixture
sys.path.insert(0,str(tool.parent/"DialogueScript"))
from verify_player import start,close,click,text_input

out=root/"Evidence/ClipReview"
out.mkdir(exist_ok=True,parents=True)
with tempfile.TemporaryDirectory(prefix="DirectorReviewControls-") as temp:
    work=Path(temp)
    exe,source,_=fixture(work,tool/"ClipReviewWindowProbe.cs")
    film="--film" in sys.argv
    cache="--cache" in sys.argv
    performance="--performance" in sys.argv
    combat="--combat" in sys.argv
    entry,exit_frame,inspection=((140,155,147) if cache else (124,165,147)) if film else (34,48,40)
    if film:
        pack=root/"Tools/Guide/练习作品/潮台·双人战斗.directorpack"
        with ZipFile(pack) as archive:archive.extractall(work/"film")
        source=work/"film/project.director"
    if performance:
        doc=json.loads(source.read_text("utf-8-sig"))
        doc["actors"][0]["actions"]=[dict(start=24,length=90,clip="Idle",speed=1,blend=0)]
        source.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    if combat:
        doc=json.loads(source.read_text("utf-8-sig"))
        doc["combatCues"]=[dict(id="review-combat",attacker=doc["actors"][0]["id"],defender=doc["actors"][1]["id"],
                                start=40,launch=48,impact=59,recover=74,reach=1.1,radius=.13,strength=1)]
        source.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    state=work/"review.txt";os.environ["DIRECTOR_REVIEW_WINDOW"]=str(state)
    process,win=start(exe,source,out/"窗口.log")
    try:
        def observe():
            for _ in range(25):
                fields=state.read_text("utf-8-sig").split()
                if len(fields)==11:return fields
                time.sleep(.015)
            raise ValueError("读取审片状态失败")

        def key(code):
            win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,code,1)
            time.sleep(.04)
            win32gui.PostMessage(win.window,win32con.WM_KEYUP,code,1)

        def wait_frame(frame):
            for _ in range(55):
                if int(observe()[1])==frame:return True
                time.sleep(.10)
            return False

        def go(frame):
            click(win,940,763)
            key(win32con.VK_END)
            for _ in range(5):key(win32con.VK_BACK)
            text_input(win,[str(frame)])
            click(win,1008,763)
            if wait_frame(frame):return
            win.capture(out/"跳帧检查.png")
            raise AssertionError((frame,observe()))

        win.capture(out/"时间线.png")
        if performance:
            click(win,498,725)             # 全身动作从 24 到 113，中途第 60 帧切镜
            assert wait_frame(24),observe()
            win.capture(out/"已选跨镜头的身体动作.png")
        if combat:
            click(win,445,786)              # 在第 60 帧切点之前选中双人交锋轨
        click(win,655,463 if film else 629) # 潮台工程展开了演员轨道
        deadline=time.monotonic()+8
        while observe()[0]!="True" and time.monotonic()<deadline:time.sleep(.1)
        assert observe()[0]=="True",observe()
        if combat:
            assert observe()[1:4]==["28","28","86"],observe()
            win.capture(out/"跨镜头看双人攻守.png")
            click(win,457,715)
            assert observe()[2:4]==["22","59"],observe()
            print("PASS 选中双人交锋后从第28帧看到第86帧，导演可切回第22–59帧的摄影镜头。")
            sys.exit(0)
        if performance:
            assert observe()[1:4]==["12","12","125"],observe()
            win.capture(out/"跨镜头看整段动作.png")
            click(win,457,715)             # 导演仍可切回当前镜头
            assert int(observe()[3])<125,observe()
            print("PASS 选中第24–113帧身体动作，跨第60帧切点，从第12帧审到第125帧。")
            sys.exit(0)
        click(win,375,715)                 # 整片
        go(entry);click(win,550,715)           # 设为入点
        go(exit_frame);click(win,650,715)      # 设为出点
        assert observe()[2:4]==[str(entry),str(exit_frame)],observe()
        click(win,707,763);click(win,842,763)
        assert observe()[4:6]==["True","True"]
        click(win,440,763);time.sleep(.5)  # 半速播放，读取实际经过的帧
        assert observe()[6]=="True" and entry<=int(observe()[1])<=exit_frame
        click(win,440,763)
        go(inspection);click(win,170,763);assert wait_frame(inspection-1),observe()
        click(win,305,763);assert wait_frame(inspection),observe()
        time.sleep(1.2)
        if cache:
            click(win,172,665) # 逐帧生成预演
            deadline=time.monotonic()+110
            while time.monotonic()<deadline and observe()[8]!="True":time.sleep(.18)
            assert observe()[7:9]==[str(exit_frame-entry+1),"True"],observe()
            assert observe()[4:6]==["False","True"],observe()
            click(win,440,763)
            click(win,576,665)
            assert observe()[10]=="True",observe()
            go(inspection)
            time.sleep(1.0)
        filename=("潮台" if film else "")+("逐帧预演" if cache else "动态审片")
        win.capture(out/(filename+".png"))
        with Image.open(out/(filename+".png")) as img:img.convert("RGB").save(out/(filename+".jpg"),quality=92)
        click(win,1108,763)
        assert observe()[0:2]==["False",str(inspection)],observe()
        print(f"PASS 时间线入出点 {entry}–{exit_frame}、半速循环、上一帧／下一帧和回到时间线第 {inspection} 帧。")
    finally:
        close(process,win)
