"""Ordinary workbench verification. Only sends input to the private Player window."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import time

from PIL import Image

tool=Path(__file__).resolve().parent
root=tool.parents[2]
out=root/"Evidence/SceneBoardModel"
sys.path.insert(0,str(tool.parent/"DialogueScript"))
from verify_player import start,close,click,text_input

fixture=runpy.run_path(str(tool.parent/"SceneBoards/verify.py"))["fixture"]
runpy.run_path(str(tool/"verify.py"))["inputs"]()
with tempfile.TemporaryDirectory(prefix="DirectorVisionWindow-") as tmp:
    work=Path(tmp)
    exe,source,_=fixture(work,tool/"SceneBoardVisionWindow.cs")
    doc=json.loads(source.read_text("utf-8-sig"))
    for i,b in enumerate(doc["boards"]):
        f=out/("source"+str(i+2)+".png")
        name="LookMedia/"+hashlib.sha256(f.read_bytes()).hexdigest()+".img"
        (work/name).write_bytes(f.read_bytes());b["image"]=name
        with Image.open(f) as im:b["imageWidth"],b["imageHeight"]=im.size
        b["feet"]=[];b["name"]="画面"+str(i+1)
    source.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    statefile=work/"window.txt"
    os.environ["DIRECTOR_VISION_WINDOW"]=str(statefile)
    os.environ["DIRECTOR_SCENE_MODEL"]=sys.argv[1]
    proc,win=start(exe,source,out/"window.log")
    def capture(name):
        win.capture(out/(name+".png"))
        with Image.open(out/(name+".png")) as im:im.convert("RGB").save(out/(name+".jpg"),quality=92)
    def state():return statefile.read_text("utf-8-sig").split("\n",1)
    try:
        original=state()[1]
        click(win,160,86);click(win,99,209)
        click(win,125,237);click(win,235,200);click(win,125,237)
        click(win,1060,160)
        capture("填写要求")
        click(win,1050,278)
        text_input(win,["戴帽男子是甲，说「潮水到了。」红发女子是乙，说「我准备好了。」各镜只说本人的一句。"])
        click(win,1063,410)
        for _ in range(80):
            if state()[0].split()[:2]==["2","2"]:break
            time.sleep(.25)
        capture("逐镜读图")
        assert state()[0].split()[:3]==["2","2","0"],state()[0]
        assert state()[1]==original
        # 读图说明会改变按键纵坐标。先找右栏并排的两个按钮的上边线。
        with Image.open(out/"逐镜读图.png") as screen:
            pixels=screen.convert("RGB")
            border=(54,68,71)
            y=next(y for y in range(485,670) if all(pixels.getpixel((x,y))==border for x in (915,930,943,1100,1160,1220)))+12
        click(win,960,y)   # 查看建议对应的第一张原图
        capture("逐镜读图")
        click(win,1150,y)  # 只采纳第一镜
        capture("第一镜已采用")
        assert state()[0].split()[:3]==["2","2","1"],state()[0]
        assert state()[1]==original
        click(win,1065,725);click(win,1065,767)
        edited=json.loads(state()[1]);assert len(edited["shots"])==len(doc["shots"])+2
        assert edited["dialogue"][-1]["text"].rstrip("。")=="潮水到了"
        click(win,940,29)
        written=json.loads(source.read_text("utf-8-sig"));assert written["boards"]==edited["boards"]
        print("SCENE_VISION_WINDOW_PASS")
    finally:
        close(proc,win)
