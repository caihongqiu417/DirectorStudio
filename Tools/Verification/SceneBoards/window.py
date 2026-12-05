"""在普通 Windows 工作台用图序和整场剧本排出两个镜头，保存后核对结果。"""
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from PIL import Image
from verify import fixture,out,tool

sys.path.insert(0,str(tool.parent/"DialogueScript"))
from verify_player import start,close,click,text_input

with tempfile.TemporaryDirectory(prefix="DirectorBoardWindow-") as temporary:
    work=Path(temporary)
    exe,source,_=fixture(work,tool/"SceneBoardWindowProbe.cs")
    observation=work/"state.json"
    os.environ["DIRECTOR_BOARD_WINDOW"]=str(observation)
    process,win=start(exe,source,out/"窗口.log")
    try:
        def state():
            time.sleep(.5)
            return json.loads(observation.read_text("utf-8-sig"))

        def capture(name):
            full=out/(name+".png");win.capture(full)
            with Image.open(full) as image:image.convert("RGB").save(out/(name+".jpg"),quality=91)

        original=state()
        click(win,160,86)    # 分镜
        click(win,99,209)    # 多图与剧本起场
        click(win,125,237)   # 将第一张已有工程图加入草案
        click(win,235,200)
        click(win,125,237)   # 第二张图
        for _ in range(3):click(win,817,478)  # 图片标定机位 → 乙的反打
        click(win,128,355)   # 粘贴整场剧本
        click(win,385,220)
        text_input(win,["甲：这里的灯还亮着。","乙：我看到了。","---","乙：我们回去吧。"])
        click(win,1068,724)  # 预览整场，同时分配两段剧本
        assert state()==original
        capture("分镜与剧本预排")
        click(win,685,123)   # 试拍此机位
        time.sleep(.4)
        capture("分镜与剧本试拍")
        click(win,1068,768)  # 写入机位、分镜与对白
        edited=state()
        assert len(edited["shots"])==4 and len(edited["boards"])==4 and len(edited["dialogue"])==4
        new=edited["dialogue"][1:]
        assert [row["text"] for row in new]==["这里的灯还亮着。","我看到了。","我们回去吧。"]
        a,b=[actor["id"] for actor in edited["actors"]]
        assert [(row["actor"],row["listener"]) for row in new]==[(a,b),(b,a),(b,a)]
        assert edited["shots"][2]["start"]==240 and edited["shots"][3]["target"]==b
        click(win,666,29)
        assert state()==original
        click(win,730,29)
        assert state()==edited
        click(win,943,29)   # 保存到临时工作副本
        time.sleep(.65)
        saved=json.loads(source.read_text("utf-8-sig"))
        assert saved["boards"]==edited["boards"] and saved["dialogue"]==edited["dialogue"]
        print("PASS 工作台双图、三个对白、真实机位、撤销、重做、保存")
    finally:
        close(process,win)
