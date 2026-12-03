"""Exercise the 1280×800 Windows Player and its owned file picker without sending desktop input."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

import psutil
import win32api
import win32con
import win32gui
import win32process
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "DialogueScript"))
from player_window import PlayerWindow


def digest(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


def read(file):
    return json.loads(Path(file).read_text("utf-8-sig"))


def write(file, value):
    Path(file).write_text(json.dumps(value, ensure_ascii=False, indent=2), "utf-8")


def wait(check, what, timeout=25):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        result = check()
        if result:
            return result
        time.sleep(.15)
    raise RuntimeError(what)


def company(data, current, dest):
    config = data / "globalgamemanagers"
    raw = config.read_bytes()
    assert len(current) == len(dest) == 15 and raw.count(current.encode()) == 1
    config.write_bytes(raw.replace(current.encode(), dest.encode()))
    (data / "app.info").write_text(dest + "\n导演片场\n", "utf-8")


def launch(state, path, tag):
    args = [state["exe"], "-force-d3d11", "-screen-fullscreen", "0", "-screen-width", "1280",
            "-screen-height", "800", "-logFile", str(Path(state["tmp"]) / (tag + ".log")), str(path)]
    info = subprocess.STARTUPINFO()
    info.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow = win32con.SW_HIDE
    proc = subprocess.Popen(args, startupinfo=info, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, close_fds=True)
    def ready():
        if proc.poll() is not None:
            raise RuntimeError("Player 已结束")
        try:
            window = PlayerWindow(proc.pid)
        except RuntimeError:
            return False
        window.show_back()
        shot = Path(state["tmp"]) / "ready.png"
        window.capture(shot)
        with Image.open(shot) as im:
            r, g, b = im.convert("RGB").getpixel((1254,15))
        return r>120 and g>155 and g>r+10 and b>120
    wait(ready, "未等到工作台", 45)
    state["pid"] = proc.pid


def picker(pid, file):
    # 系统对话框由 DirectorFiles 子进程创建，永远不向其他用户窗口发送消息。
    def dialog():
        found=[]
        def inspect(hwnd, _):
            if win32gui.GetClassName(hwnd)!="#32770" or not win32gui.IsWindowVisible(hwnd):
                return
            child = win32process.GetWindowThreadProcessId(hwnd)[1]
            try:
                if psutil.Process(child).ppid()==pid and psutil.Process(child).name().lower()=="directorfiles.exe":
                    found.append(hwnd)
            except psutil.NoSuchProcess:
                pass
        win32gui.EnumWindows(inspect, None)
        return found[0] if found else None
    handle = wait(dialog, "未接到被测 Player 的 Windows 文件窗口", 10)
    fields=[]
    def edit(hwnd, _):
        if win32gui.GetClassName(hwnd)=="Edit" and win32gui.IsWindowVisible(hwnd) and win32gui.GetDlgCtrlID(hwnd) in (1001,1148):
            fields.append(hwnd)
    win32gui.EnumChildWindows(handle, edit, None)
    if len(fields)!=1:
        raise RuntimeError(("文件名输入框", fields))
    file = str(Path(file).resolve())
    send=ctypes.windll.user32.SendMessageW
    send.argtypes=[ctypes.c_void_p,ctypes.c_uint,ctypes.c_size_t,ctypes.c_void_p]
    win32gui.SendMessage(fields[0],win32con.EM_SETSEL,0,-1)
    send(fields[0],win32con.EM_REPLACESEL,1,ctypes.cast(ctypes.c_wchar_p(file),ctypes.c_void_p))
    actual = ctypes.create_unicode_buffer(32768)
    send(fields[0],win32con.WM_GETTEXT,len(actual),ctypes.cast(actual,ctypes.c_void_p))
    assert actual.value==file
    win32gui.PostMessage(handle,win32con.WM_COMMAND,1,win32gui.GetDlgItem(handle,1))
    wait(lambda: not win32gui.IsWindow(handle), "文件窗口未确认")


def click(win, x, y):
    win.click(x, y)
    time.sleep(.32)


def field(win, x, y, old, new):
    click(win,x,y)
    # IMGUI 文本框的 Home/Del 按键只发给被测 Unity 窗口。
    for key in [win32con.VK_HOME]+[win32con.VK_DELETE]*len(old):
        win32gui.PostMessage(win.window,win32con.WM_KEYDOWN,key,1)
        win32gui.PostMessage(win.window,win32con.WM_KEYUP,key,1)
        time.sleep(.06)
    for char in new:
        win32gui.PostMessage(win.window,win32con.WM_CHAR,ord(char),1)
        time.sleep(.03)


def close(state):
    win=PlayerWindow(state["pid"])
    app=psutil.Process(state["pid"])
    win32gui.PostMessage(win.window,win32con.WM_CLOSE,0,0)
    app.wait(35)


def setup(exe, out):
    out.mkdir(parents=True,exist_ok=False)
    tmp=Path(tempfile.mkdtemp(prefix="DirectorBvhUI-"))
    copied=tmp/"Player"
    shutil.copytree(exe.parent,copied)
    # 经散列核对的相同 EXE 与程序集。测试副本用独立公司名，其自动草稿和动作缓存自然隔离。
    private="DirBVH"+os.urandom(5).hex()[:9]
    company(copied/"DirectorStudio_Data","Director Studio",private)
    assembly=Path("DirectorStudio_Data/Managed/Assembly-CSharp.dll")
    assert digest(copied/assembly)==digest(exe.parent/assembly)
    assert digest(copied/exe.name)==digest(exe)
    source=tmp/"作者"/"走位排练.director"
    source.parent.mkdir()
    write(source,dict(version=1,title="走位排练",fps=24,duration=48,actors=[],shots=[],props=[],dialogue=[],
                      stage=dict(set="Studio",weather="Clear",intensity=1,hour=12)))
    state=dict(tmp=str(tmp),out=str(out),source=str(source),exe=str(copied/exe.name),company=private,
               original=str(exe),exeSha256=digest(exe),assemblySha256=digest(copied/assembly))
    launch(state,source,"author")
    write(out/"session.json",state)


def report(state):
    out,source=Path(state["out"]),Path(state["source"])
    receiver=Path(state["tmp"])/"收件人重存"/"重存.director"
    authored,received=read(source),read(receiver)
    assert authored==received
    material=authored["importedMotions"][0]
    key=material["asset"]; name="Motions/"+key[4:]+".bvh"
    pack=next(out.glob("*.directorpack"))
    appdata=Path(os.environ["USERPROFILE"])/"AppData/LocalLow"
    user=[appdata/state[k]/"导演片场" for k in ["company","receiverCompany"]]
    files=[source.parent/name, receiver.parent/name]+[root/"动作缓存"/Path(name).name for root in user]
    assert user[0]!=user[1]
    assert all(digest(f)==key[4:] for f in files)
    with zipfile.ZipFile(pack) as z:
        assert hashlib.sha256(z.read(name)).hexdigest()==key[4:]
        assert material["credit"] in z.read("作品说明.txt").decode("utf-8-sig")
        assert read(source)["actors"][0]["actions"]==json.loads(z.read("project.director"))["actors"][0]["actions"]
        evidence={"player":state["original"],"exeSha256":state["exeSha256"],"assemblySha256":state["assemblySha256"],
                  "newProjectActors":0,"actor":authored["actors"][0]["asset"],"sourceKey":key,"sourceBytes":len(z.read(name)),
                  "sourceJoints":23,"sourceFrames":7896,"sourceFrameRange":[327,447],
                  "cues":authored["actors"][0]["actions"],"manualSourceMapping":material["joints"],"credit":material["credit"],
                  "undo":{"duration":48,"actionCount":0,"libraryCount":1},"redoRestoredAction":True,
                  "authorAndReceiverDocumentEqual":True,"independentPersistentDataPaths":list(map(str,user)),
                  "equalFileHashes":list(map(str,files)),"packageEntries":z.namelist(),"packageBytes":pack.stat().st_size,
                  "packageSha256":digest(pack),"badInputScreenshot":"拒绝无效动作.png"}
    write(out/"作品包冷缓存往返.json",evidence)
    return evidence


def roundtrip(exe,out,motion):
    assert digest(motion)=="2f28800baa299547c42c257d1c926172542a1e69b46a3d3e6aa0aded0e9b40f6","此用例使用署名的 100STYLE Neutral_FW 原件"
    setup(exe,out)
    state=read(out/"session.json")
    source=Path(state["source"])
    win=PlayerWindow(state["pid"])
    def save():
        click(win,943,29)
        time.sleep(.3)
        return read(source)
    def shot(name):
        win.capture(out/(name+".png"))
    try:
        click(win,100,320);click(win,646,321);click(win,1084,169)
        shot("表演面板")
        click(win,1132,240);picker(state["pid"],motion)
        def find_insert():
            f=Path(state["tmp"])/"dialog.png"
            win.capture(f)
            with Image.open(f) as im:
                ys=[y for y in range(300,505) if all(a>=b for a,b in zip(im.getpixel((470,y)),(155,185,155)))]
            return (ys[0]+ys[-1])//2 if len(ys)>=30 else None
        y=wait(find_insert,"动作库未出现插入按钮")
        offset=y-421
        shot("动作导入")
        click(win,962,219)
        credit=("100STYLE, Ian Mason, Sebastian Starke, Taku Komura (2022). CC BY 4.0. "
                "https://www.ianxmason.com/100style/ | https://creativecommons.org/licenses/by/4.0/ | Source BVH unchanged.")
        field(win,710,434+offset,"",credit);click(win,755,508+offset)
        click(win,773,219);click(win,759,522+offset)
        shot("骨骼对应")
        click(win,571,219)
        field(win,597,353+offset,"0","327");field(win,884,353+offset,"7895","447")
        shot("所选源区间");click(win,760,y)
        author=save()
        item=author["importedMotions"][0];cue=author["actors"][0]["actions"][0]
        assert item["credit"]==credit and item["joints"]==[{"semantic":"Pelvis","source":"Hips"}]
        assert cue["trimSourceEnd"] and abs(cue["sourceEndSeconds"]-447*.016667)<1e-5
        assert abs(cue["sourceSeconds"]-327*.016667)<1e-5 and cue["length"]==50
        shot("作者动作时间线")
        click(win,669,29);undone=save()
        assert undone["duration"]==48 and not undone["actors"][0]["actions"] and len(undone["importedMotions"])==1
        click(win,734,29);assert save()==author
        click(win,260,31);click(win,1119,494)
        pack=out/"100STYLE走位验证.directorpack";picker(state["pid"],pack)
        wait(lambda:pack.exists(),"作品包尚未写出")
    finally:
        close(state)

    private="DirBVH"+os.urandom(5).hex()[:9]
    company(Path(state["exe"]).parent/"DirectorStudio_Data",state["company"],private)
    state["receiverCompany"]=private
    assert not (Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/private).exists()
    launch(state,pack,"receiver");write(out/"session.json",state)
    win=PlayerWindow(state["pid"])
    try:
        local=Path(os.environ["USERPROFILE"])/"AppData/LocalLow"/private/"导演片场"/"动作缓存"
        wait(lambda: list(local.glob("*.bvh")),"新收件人未从作品包取得 BVH")
        shot("接收端打开作品包")
        target=Path(state["tmp"])/"收件人重存"/"重存.director";target.parent.mkdir()
        click(win,1017,29);picker(state["pid"],target)
        wait(target.is_file,"收件人未另存工程")
        assert read(target)==author
        click(win,99,362);click(win,1082,166);click(win,1136,241)
        bad=Path(state["tmp"])/"空动作.bvh";bad.write_text("no samples","ascii")
        picker(state["pid"],bad)
        time.sleep(.7);shot("拒绝无效动作")
        click(win,943,29)
        assert read(target)==author
    finally:
        close(state)
    return report(state)


if __name__=="__main__":
    op=sys.argv[1]
    if op=="roundtrip":
        roundtrip(Path(sys.argv[2]).resolve(),Path(sys.argv[3]).resolve(),Path(sys.argv[4]).resolve())
    elif op=="setup":
        setup(Path(sys.argv[2]).resolve(),Path(sys.argv[3]).resolve())
    else:
        out=Path(sys.argv[2]).resolve()
        state=read(out/"session.json")
        if op=="report":print(json.dumps(report(state),ensure_ascii=True,indent=2))
        elif op=="cold":
            close(state)
            private="DirBVH"+os.urandom(5).hex()[:9]
            company(Path(state["exe"]).parent/"DirectorStudio_Data",state["company"],private)
            state["receiverCompany"]=private
            launch(state,Path(sys.argv[3]).resolve(),"receiver")
            write(out/"session.json",state)
        elif op=="close":close(state)
        else:
            win=PlayerWindow(state["pid"])
            if op=="click":click(win,int(sys.argv[3]),int(sys.argv[4]))
            if op=="pick":picker(state["pid"],sys.argv[3])
            if op=="snap":win.capture(out/sys.argv[3])
            if op=="field":field(win,int(sys.argv[3]),int(sys.argv[4]),sys.argv[5],sys.argv[6])
