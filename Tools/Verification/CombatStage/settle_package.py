"""用正式工作台的“打包可编辑作品”和“打开作品包”往返，检查两条续演时长与原件。"""
import argparse
import ctypes
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time
from zipfile import ZipFile

import psutil
import win32con
import win32gui
import win32process
from settle_ab import ORIGINAL, difference, render, sha, write

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"DialogueScript"))
from verify_player import click, close, start


def dialog_for(run,title):
    deadline=time.monotonic()+15
    while time.monotonic()<deadline:
        children={p.pid for p in psutil.Process(run.pid).children(recursive=True)}
        windows=[]
        def visit(h,_):
            if (win32process.GetWindowThreadProcessId(h)[1] in children and
                win32gui.GetClassName(h)=="#32770" and title in win32gui.GetWindowText(h)):
                windows.append(h)
        win32gui.EnumWindows(visit,None)
        if windows:return windows[0]
        time.sleep(.2)
    raise TimeoutError(title)


def choose(run,title,path=None):
    hwnd=dialog_for(run,title)
    deadline=time.monotonic()+15
    while True:
        controls=[]
        win32gui.EnumChildWindows(hwnd,lambda h,_: controls.append(h),None)
        edits=[h for h in controls if win32gui.GetClassName(h)=="Edit" and win32gui.IsWindowVisible(h)]
        if edits:break
        if time.monotonic()>=deadline:
            raise TimeoutError(f"{title}的文件名框未绘出：{[win32gui.GetClassName(h) for h in controls]}")
        time.sleep(.15)
    # Windows 先创建对话框，再创建其文件名框。文件名排在地址栏之下。
    if path is not None:
        edit=max(edits,key=lambda h:win32gui.GetWindowRect(h)[1])
        win32gui.SendMessage(edit,win32con.WM_SETTEXT,0,str(path))
    button=win32gui.GetDlgItem(hwnd,1)
    win32gui.PostMessage(button,win32con.BM_CLICK,0,0)


def source_members(pack):
    with ZipFile(pack) as archive:
        entries=dict(line.split("  ",1)[::-1] for line in archive.read("package.sha256").decode("utf-8-sig").splitlines())
        assert set(entries)==set(archive.namelist())-{"package.sha256"}
        return entries,json.loads(archive.read("project.director").decode("utf-8-sig"))


def roundtrip(exe,out,original):
    assert sha(original)==ORIGINAL
    packed=out/"Settle-Rehearsal-07.directorpack"
    scene=out/"source"/"take-07-front.director"
    requested=json.loads(scene.read_text("utf-8"))
    default_package=scene.parent/(requested["title"]+".directorpack")
    docs=ctypes.create_unicode_buffer(1024)
    if ctypes.windll.shell32.SHGetFolderPathW(0,5,0,0,docs):raise OSError("文档目录不可用")
    opened=Path(docs.value)/"导演片场"/"打开的作品"
    prior=set(opened.glob(packed.stem+"-*"))
    run,win=start(exe,scene,out/"正常工作台-打包与复开.log")
    try:
        click(win,240,26)
        win.capture(out/"正常工作台-作品文件.png")
        if not packed.exists():
            # 工作台默认用作品名保存。发行件只换文件名，整个归档字节保持原样。
            if not default_package.is_file():
                click(win,1140,494);choose(run,"打包可编辑作品")
                deadline=time.monotonic()+120
                while not default_package.is_file() and time.monotonic()<deadline:time.sleep(.4)
                if not default_package.is_file():raise TimeoutError("未收到工作台作品包")
            shutil.copyfile(default_package,packed)
        entries,project=source_members(packed);old,_=source_members(original)
        assert project==requested, "包内工程和导演设定有差异"
        assert project["duration"]==54 and project["fps"]==24
        q=project["combatCues"][0]
        for part in ("attackTiming","reactionTiming"):
            assert q[part]["settleSeconds"]==.5
        for member,digest in old.items():
            if member.startswith(("Models/","Motions/","Credits/")):assert entries[member]==digest,member
        # 打开刚出的作品，客户端会另建目录、核验 manifest 并在失败时收回该目录。
        time.sleep(1)
        click(win,1140,533);choose(run,"打开可编辑作品包",packed)
        deadline=time.monotonic()+180;folder=None
        while time.monotonic()<deadline:
            for candidate in set(opened.glob(packed.stem+"-*"))-prior:
                if (candidate/"package.sha256").is_file() and all((candidate/k).is_file() for k in entries):
                    if all(sha(candidate/k)==v for k,v in entries.items()):folder=candidate;break
            if folder:break
            time.sleep(.5)
        if not folder:raise TimeoutError("正式工作台未复开所有包内记录")
        time.sleep(10)
        if not (folder/"project.director").exists():raise RuntimeError("打开包后工作台未能保留工程")
        win.capture(out/"正常工作台-已复开.png")
        receipt=dict(original=ORIGINAL, package=sha(packed), members=entries, reopened=str(folder),
                     playerAssembly=sha(exe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"), frames=54, fps=24)
        write(out/"作品包复开.json",receipt)
    finally:
        close(run,win)
    # 再从客户端刚打开的独立目录逐帧出片，能同时查出作品包带错场景、摄像机或素材的问题。
    movie=out/"07-from-package.mp4"
    receipt["reopenedStream"]=render(exe,folder/"project.director",movie,out/"07-from-package.log")
    receipt["reopenedMovie"]=sha(movie)
    samples=difference(out/"07-front.mp4",movie)
    receipt["reopenedMaxMeanChannelDifference"]=max(s["meanChannelDifference"] for s in samples)
    receipt["reopenedMaxFractionPixelsOver12"]=max(s["fractionPixelsOver12"] for s in samples)
    def rgb_digest(file):
        line=subprocess.check_output(["ffmpeg","-v","error","-i",file,"-map","0:v:0","-pix_fmt","rgb24",
                                      "-f","hash","-hash","sha256","-"],text=True)
        return line.strip().split("=",1)[1]
    receipt["decodedRGB24Sha256"]=rgb_digest(movie)
    assert receipt["decodedRGB24Sha256"]==rgb_digest(out/"07-front.mp4"), "复开后有像素改变"
    write(out/"作品包复开.json",receipt)
    return packed


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--player",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    p.add_argument("--source",type=Path,required=True);args=p.parse_args()
    print(roundtrip(args.player.resolve(),args.out.resolve(),args.source.resolve()))
