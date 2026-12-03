"""用 1280×800 的真实 Windows Player 测可编辑阵列、隐含起势、整圈旋转与重开。"""
import json
import math
from pathlib import Path
import shutil
import sys
import tempfile
import time

import numpy as np
import win32con
import win32gui

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "DialogueScript"))
from verify_player import start, close, click, read, digest


def replace_number(win, x, y, value):
    click(win, x, y)
    for key in [win32con.VK_END] + [win32con.VK_BACK]*6:
        win32gui.PostMessage(win.window, win32con.WM_KEYDOWN, key, 1)
        win32gui.PostMessage(win.window, win32con.WM_KEYUP, key, 1)
        time.sleep(.045)
    for ch in str(value):
        win32gui.PostMessage(win.window, win32con.WM_CHAR, ord(ch), 1)
        time.sleep(.045)


def arr(d):
    return np.array([d[k] for k in "xyz"])


def rotate(yaw, vec):
    a = math.radians(yaw)
    x,y,z=vec
    return np.array([math.cos(a)*x + math.sin(a)*z, y, -math.sin(a)*x + math.cos(a)*z])


def main():
    official=Path(sys.argv[1]).resolve()
    evidence=Path(sys.argv[2]).resolve()
    evidence.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="DirectorEnsemble-") as folder:
        temp=Path(folder)
        game=temp/"game"
        shutil.copytree(official.parent,game)
        data=game/"DirectorStudio_Data"
        cfg=data/"globalgamemanagers"
        company=b"Director QAForm"
        b=cfg.read_bytes()
        assert b.count(b"Director Studio")==1 and len(company)==len(b"Director Studio")
        cfg.write_bytes(b.replace(b"Director Studio",company))
        (data/"app.info").write_text(company.decode()+"\n导演片场\n","utf8")
        exe=game/official.name
        examples=data/"StreamingAssets/Examples"
        source=temp/"arc.director"
        story=read(examples/"LanternEnsemble.director")
        actor=story["props"][0]
        actor["motion"][0]["frame"]=8
        actor["motion"][0]["position"]=dict(x=-3.55,y=.37,z=12.10)
        actor["motion"][-1]["rotation"]["y"]=427
        actor["sockets"]=[dict(id="tie",label="挂点",position=dict(x=0,y=.81,z=0),forward=dict(x=0,y=1,z=0))]
        actor["finishes"]=[dict(slot="金星山纹绢纸",roughness=.88,metallic=.23,keepPattern=True,tint=dict(r=.97,g=.91,b=.94,a=1))]
        story["duration"]=49
        source.write_text(json.dumps(story,ensure_ascii=False),"utf8")
        models=temp/"Models"
        models.mkdir()
        asset=actor["asset"][4:]+".glb"
        shutil.copyfile(examples/"Models"/asset,models/asset)
        run,win=start(exe,source,evidence/"操作.log")
        try:
            click(win,95,542)
            click(win,1126,130)
            win.capture(evidence/"参数.png")
            replace_number(win,1135,377,25)
            click(win,1130,417)
            time.sleep(.35)
            click(win,940,29)
            written=read(source)
            (evidence/"本次写入.json").write_text(json.dumps(written,ensure_ascii=False,indent=2),"utf8")
            assert len(written["props"])==5, "检查工作台截图中角度输入框和生成按钮的位置"
            original=written["props"][0]
            for saved, authored in zip(original["motion"],actor["motion"],strict=True):
                assert saved["frame"]==authored["frame"] and np.allclose(arr(saved["position"]),arr(authored["position"]),rtol=0,atol=1.e-6)
            assert len({p["id"] for p in written["props"]})==5
            assert written["duration"]==73
            for i,p in enumerate(written["props"][1:],1):
                assert p["asset"]==actor["asset"] and p["finishes"]==original["finishes"] and p["sockets"]==original["sockets"]
                assert [k["frame"] for k in p["motion"]]==[6*i,8+6*i,48+6*i]
                offset=sum((rotate(25*j,[.8,0,0]) for j in range(i)), np.zeros(3))
                assert np.linalg.norm(arr(p["position"])-arr(original["position"])-offset)<2.e-5
                assert p["motion"][0]["position"]==p["position"]
                for actual,ref in zip(p["motion"][1:],original["motion"]):
                    assert np.linalg.norm((arr(actual["position"])-arr(p["position"]))-
                                          rotate(i*25,arr(ref["position"])-arr(original["position"])))<2.e-5
                    for handle in ("inHandle","outHandle"):
                        assert np.linalg.norm(arr(actual[handle])-rotate(i*25,arr(ref[handle])))<2.e-5
                    assert abs(actual["rotation"]["y"]-ref["rotation"]["y"]-i*25)<.0001
            click(win,667,30);click(win,940,29)
            assert len(read(source)["props"])==1 and read(source)["duration"]==49
            click(win,733,30);click(win,940,29)
            assert read(source)["props"]==written["props"] and read(source)["duration"]==73
        finally:
            close(run,win)
        run,win=start(exe,source,evidence/"重开.log")
        try:
            click(win,536,656)
            win.capture(evidence/"弧形排演重开.png")
        finally:
            close(run,win)
        shutil.copyfile(source,evidence/"弧形排演.director")
        (evidence/"Models").mkdir(exist_ok=True)
        shutil.copyfile(models/asset,evidence/"Models"/asset)
        result=dict(source=str(official),assembly=digest(data/"Managed/Assembly-CSharp.dll"),
                    model=asset,delayFrames=6,turnDeg=25,instances=5,uniqueIDs=True,sharedSourceFile=True,
                    preserved=["独立模型与材质引用","局部接点","隐含首帧的静止等待","世界贝塞尔手柄","多圈欧拉旋转"],
                    duration=[49,73,49,73],reopened=True)
        (evidence/"正式窗口验收.json").write_text(json.dumps(result,ensure_ascii=False,indent=2),"utf8")
        print("PASS",flush=True)


if __name__=="__main__":
    main()
