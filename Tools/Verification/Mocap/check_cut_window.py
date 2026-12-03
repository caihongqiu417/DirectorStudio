"""通过正式 Player 的工作台拍两张切点监看图，并从保存文件校对新参考。"""
import hashlib
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageChops, ImageStat
import win32api
import win32con
import win32gui

root = Path(__file__).resolve().parents[3]
sys.path.insert(0,str(root/"Tools/Verification/DialogueScript"))
from verify_player import click, close, digest, read, start


def main():
    original=Path(sys.argv[1]).resolve()
    evidence=Path(sys.argv[2]).resolve()
    evidence.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="DirectorCut-") as folder:
        temp=Path(folder)
        game=temp/"game"
        shutil.copytree(original.parent,game)
        data=game/"DirectorStudio_Data"
        cfg=data/"globalgamemanagers"
        raw=cfg.read_bytes()
        private=b"Director QCuts7"
        assert raw.count(b"Director Studio")==1 and len(private)==15
        cfg.write_bytes(raw.replace(b"Director Studio",private))
        (data/"app.info").write_text(private.decode()+"\n导演片场\n","utf8")
        source=temp/"cut.director"
        examples=data/"StreamingAssets/Examples"
        shutil.copyfile(examples/"BvhExchange.director",source)
        shutil.copytree(examples/"Motions",temp/"Motions")
        ref=read(source)["look"].get("reference")
        if ref:
            (temp/ref).parent.mkdir(exist_ok=True)
            shutil.copyfile(examples/ref,temp/ref)
        for prop in read(source)["props"]:
            if prop["asset"].startswith("glb:"):
                path=Path("Models")/(prop["asset"].split(":")[1]+".glb")
                (temp/path).parent.mkdir(exist_ok=True)
                shutil.copyfile(examples/path,temp/path)
        exe=game/original.name
        assert digest(data/"Managed/Assembly-CSharp.dll")==digest(original.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll")

        run,win=start(exe,source,evidence/"操作.log")
        try:
            # 客户区 1280x800，使用和片场一致的逻辑像素缩放。
            scale=1280/1130
            W=1280/scale;H=800/scale
            box_x=(W-1020)/2;box_y=(H-min(712,H-18))/2
            x=box_x+16;y=box_y+10
            def hit(a,b):
                click(win,round(a*scale),round(b*scale))
            def shot(name):
                time.sleep(.35)
                win.capture(evidence/(name+".png"))
            hit(W-10-sum([104,85,71,60,60,60,8,57,57])-31,26)
            shot("跨镜监看")
            hit(x+670,y+15)
            shot("第一个切点")
            hit(x+795,y+15)
            shot("并排大图")
            hit(283,26)
            shot("划像居中")
            slider_y=round((H-29)*scale)
            start_x=round((124+(W-155)/2)*scale)
            for msg,button,screen_x in [(win32con.WM_LBUTTONDOWN,win32con.MK_LBUTTON,start_x),
                    (win32con.WM_MOUSEMOVE,win32con.MK_LBUTTON,1000),(win32con.WM_LBUTTONUP,0,1000)]:
                win32gui.PostMessage(win.window,msg,button,win32api.MAKELONG(screen_x,slider_y))
                time.sleep(.2)
            shot("划像右移")
            with Image.open(evidence/"划像居中.png") as mid, Image.open(evidence/"划像右移.png") as moved:
                diff=ImageChops.difference(mid.convert("RGB"),moved.convert("RGB"))
                changed=ImageStat.Stat(diff.crop((760,260,870,490))).mean
                untouched=ImageStat.Stat(diff.crop((270,260,380,490))).mean
                assert max(changed)>2 and max(untouched)<.2,(changed,untouched)
            hit(W-74,26)
            # 在切后图上定位，保存这格为整片的参考。先从验证工程读出真实切点帧。
            labels=sorted(s["start"] for s in read(source)["shots"])
            assert labels[:3]==[0,19,46]
            hit(x+735,y+147)
            ref_y=y+38+37+((988-18)/4)*9/16+26+31
            ref_height=min(130,(box_y+min(712,H-18)-ref_y)*.30)
            hit(x+209,ref_y+ref_height+18)
            shot("采用切后参考")
            hit(x+600,y+38+14)
            shot("第二个切点")
            hit(box_x+1020-55,y+15)
            click(win,940,29)
            project=read(source)
            ref=project["look"]["reference"]
            assert "第 19 帧" in project["look"]["referenceNote"],project["look"]
            attached=temp/ref
            assert ref=="LookMedia/"+hashlib.sha256(attached.read_bytes()).hexdigest()+".img"
            with Image.open(attached) as img:
                assert img.size==(960,540)
                img.save(evidence/"工程中的切后参考.png")
            # 核对两个监看页捕捉了两次不同切换。采画面内部，排除页标题与按钮的变化。
            box=(365,146,910,231)
            left=Image.open(evidence/"第一个切点.png").convert("RGB").crop(box)
            right=Image.open(evidence/"第二个切点.png").convert("RGB").crop(box)
            delta=ImageStat.Stat(ImageChops.difference(left,right)).mean
            assert max(delta)>2,delta
        finally:
            close(run,win)
        report=dict(player=digest(exe),assembly=digest(data/"Managed/Assembly-CSharp.dll"),pairs=[[18,19],[45,46]],
                    wipeChangedRGB8=changed,wipeUnchangedRGB8=untouched,
                    savedReference=ref,savedNote=project["look"]["referenceNote"],referencePixels=[960,540],
                    crop=box,meanAbsRGB8AcrossTwoCuts=delta)
        (evidence/"切点与定帧.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),"utf-8")
        print("PASS",report)

if __name__=="__main__":
    main()
